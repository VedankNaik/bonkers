import RAPIER from '@dimforge/rapier3d-compat';
import { buildArena, clearRespawnSpot, respawnPoint } from './arena';
import { bodyPose } from './body-pose';
import { CHARACTER_DENSITY, createCharacter, type Character } from './character';
import { createGrabTargets } from './grab-targets';
import { NO_INPUT } from './input';
import type {
  CharacterId,
  InputsByCharacterId,
  SimEvent,
  Simulation,
  SimulationConfig,
  Snapshot,
  TestBodySpec,
  Tuning,
  Vec3,
} from './types';

export const TICK_RATE = 60;
const GRAVITY = 9.81;
/** A Character's pelvis below this has fallen off the Arena, so it no longer blocks a respawn spot. */
const OCCUPYING_MIN_HEIGHT = -1;

const DEFAULT_TUNING: Tuning = {
  solverIterations: 4,
  motorStiffness: 400,
  motorDamping: 40,
  pelvisSpring: 400,
  pelvisDamping: 40,
  groundDrag: 4,
  uprightTorque: 400,
  uprightDamping: 40,
  moveForce: 12,
  turnTorque: 150,
  turnDamping: 25,
  jumpSpeed: 4.5,
  stepFrequency: 2,
  stepAngle: 0.5,
  stepStiffness: 1500,
  stepDamping: 60,
  respawnDelay: 2,
  reachForce: 0.75,
  grabStrength: 2,
  carryStrength: 1.5,
  punchStrength: 4,
  stunThreshold: 1,
  stunDrain: 0.15,
  stunDuration: 5,
};

let rapierReady: Promise<void> | undefined;

function initRapier(): Promise<void> {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

/** A Character in the Sandbox, plus what the sim tracks about it between ticks. */
interface SandboxCharacter {
  readonly id: CharacterId;
  character: Character;
  /** Where it respawns: always standing on the Arena. */
  readonly respawnAt: Vec3;
  /** Tick it was rung out on, while waiting to respawn. */
  rungOutAtTick: number | undefined;
  /** Whether last tick's input asked to respawn; a request acts only when first made. */
  respawnRequestedLastTick: boolean;
}

interface TrackedBody {
  readonly spec: TestBodySpec;
  readonly body: RAPIER.RigidBody;
}

export async function createSimulation(config: SimulationConfig = {}): Promise<Simulation> {
  await initRapier();

  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / TICK_RATE;
  // Collects the contact forces on Characters' heads each step, for their Stun meters.
  const physicsEvents = new RAPIER.EventQueue(true);

  const grabTargets = createGrabTargets();
  const arena = buildArena();
  // The Arena hangs off one fixed body, so a Grab's joint has something to attach to.
  const arenaBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  for (const box of arena.boxes) {
    const { center: c, halfExtents: h } = box;
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(c.x, c.y, c.z), arenaBody);
    grabTargets.add(collider, { kind: 'arena', part: box.kind });
  }

  const bodies: TrackedBody[] = (config.testBodies ?? []).map((spec) => {
    const { x, y, z } = spec.position;
    const v = spec.velocity ?? { x: 0, y: 0, z: 0 };
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setLinvel(v.x, v.y, v.z));
    // Test bodies weigh the same per volume as Characters, so a thrown one is a meaningful shove.
    world.createCollider(RAPIER.ColliderDesc.ball(spec.radius).setDensity(CHARACTER_DENSITY), body);
    return { spec, body };
  });

  // Map iteration follows insertion order, so stepping order is reproducible.
  const characters = new Map<CharacterId, SandboxCharacter>();
  let tuning: Tuning = { ...DEFAULT_TUNING, ...config.tuning };
  let tick = 0;
  let events: SimEvent[] = [];

  function spawnCharacter(id: CharacterId, feet: Vec3): Character {
    const character = createCharacter(world, id, feet, grabTargets);
    character.applyMotorTuning(tuning);
    return character;
  }

  /** Pelvis positions of the other Characters standing on (or just above) the Arena. */
  function occupiedSpots(except: SandboxCharacter): Vec3[] {
    const spots: Vec3[] = [];
    for (const other of characters.values()) {
      if (other === except || other.rungOutAtTick !== undefined) continue;
      const pelvis = other.character.pelvisPosition();
      if (pelvis.y > OCCUPYING_MIN_HEIGHT) spots.push(pelvis);
    }
    return spots;
  }

  /** Let go of the Character in every other Character's Hands, then remove its bodies from the world. */
  function destroyCharacter(entry: SandboxCharacter): void {
    for (const other of characters.values()) if (other !== entry) other.character.releaseGrabsOn(entry.id);
    entry.character.destroy();
  }

  /** Rebuild the Character standing at rest at its respawn point, or the nearest clear spot. */
  function respawn(entry: SandboxCharacter): void {
    destroyCharacter(entry);
    const spot = clearRespawnSpot(entry.respawnAt, occupiedSpots(entry));
    entry.character = spawnCharacter(entry.id, spot);
    entry.rungOutAtTick = undefined;
    events.push({ kind: 'respawn', characterId: entry.id });
  }

  function updateRingOut(entry: SandboxCharacter): void {
    if (entry.rungOutAtTick === undefined) {
      if (entry.character.pelvisPosition().y < arena.killHeight) {
        entry.rungOutAtTick = tick;
        events.push({ kind: 'ringOut', characterId: entry.id });
      }
    } else if ((tick - entry.rungOutAtTick) / TICK_RATE >= tuning.respawnDelay) {
      respawn(entry);
    }
  }

  return {
    arena,

    get tuning() {
      return tuning;
    },

    addCharacter(spec) {
      if (characters.has(spec.id)) throw new Error(`a Character with id ${spec.id} already exists`);
      characters.set(spec.id, {
        id: spec.id,
        character: spawnCharacter(spec.id, spec.position),
        respawnAt: respawnPoint(spec.position),
        rungOutAtTick: undefined,
        respawnRequestedLastTick: false,
      });
    },

    removeCharacter(id) {
      const entry = characters.get(id);
      if (!entry) throw new Error(`no Character with id ${id}`);
      destroyCharacter(entry);
      characters.delete(id);
    },

    setTuning(changes) {
      tuning = { ...tuning, ...changes };
      for (const { character } of characters.values()) character.applyMotorTuning(tuning);
    },

    step(inputs: InputsByCharacterId): void {
      events = [];
      world.numSolverIterations = Math.max(1, Math.round(tuning.solverIterations));
      for (const entry of characters.values()) {
        const requested = inputs[entry.id]?.respawn ?? false;
        if (requested && !entry.respawnRequestedLastTick) respawn(entry);
        entry.respawnRequestedLastTick = requested;
      }
      for (const { id, character } of characters.values()) character.drive(inputs[id] ?? NO_INPUT, tuning, world.timestep);
      world.step(physicsEvents);
      physicsEvents.drainContactForceEvents((contact) => {
        const [a, b, force] = [contact.collider1(), contact.collider2(), contact.totalForceMagnitude()];
        for (const { character } of characters.values()) {
          if (character.headCollider === a) character.feelHeadImpact(b, force, tuning, world.timestep);
          else if (character.headCollider === b) character.feelHeadImpact(a, force, tuning, world.timestep);
        }
      });
      tick++;
      for (const entry of characters.values()) updateRingOut(entry);
    },

    snapshot(): Snapshot {
      return {
        tick,
        bodies: bodies.map(({ spec, body }) => bodyPose(spec.id, { kind: 'sphere', radius: spec.radius }, body)),
        characters: [...characters.values()].map(({ character }) => character.snapshot()),
        events,
      };
    },
  };
}
