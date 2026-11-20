import RAPIER from '@dimforge/rapier3d-compat';
import { buildArena } from './arena';
import { bodyPose } from './body-pose';
import { CHARACTER_DENSITY, createCharacter, type Character } from './character';
import type {
  CharacterId,
  InputsByCharacterId,
  Simulation,
  SimulationConfig,
  Snapshot,
  TestBodySpec,
  Tuning,
} from './types';

export const TICK_RATE = 60;
const GRAVITY = 9.81;

const DEFAULT_TUNING: Tuning = {
  motorStiffness: 400,
  motorDamping: 40,
  pelvisSpring: 400,
  pelvisDamping: 40,
  groundDrag: 4,
  uprightTorque: 400,
  uprightDamping: 40,
};

let rapierReady: Promise<void> | undefined;

function initRapier(): Promise<void> {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

interface TrackedBody {
  readonly spec: TestBodySpec;
  readonly body: RAPIER.RigidBody;
}

export async function createSimulation(config: SimulationConfig = {}): Promise<Simulation> {
  await initRapier();

  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / TICK_RATE;

  const arena = buildArena();
  for (const box of arena.boxes) {
    const { center: c, halfExtents: h } = box;
    world.createCollider(RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(c.x, c.y, c.z));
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
  const characters = new Map<CharacterId, Character>();
  let tuning: Tuning = { ...DEFAULT_TUNING, ...config.tuning };
  let tick = 0;

  return {
    arena,

    get tuning() {
      return tuning;
    },

    addCharacter(spec) {
      if (characters.has(spec.id)) throw new Error(`a Character with id ${spec.id} already exists`);
      const character = createCharacter(world, spec.id, spec.position);
      character.applyMotorTuning(tuning);
      characters.set(spec.id, character);
    },

    removeCharacter(id) {
      const character = characters.get(id);
      if (!character) throw new Error(`no Character with id ${id}`);
      character.destroy();
      characters.delete(id);
    },

    setTuning(changes) {
      tuning = { ...tuning, ...changes };
      for (const character of characters.values()) character.applyMotorTuning(tuning);
    },

    // No Character acts on its input yet: every Character behaves as a Dummy.
    step(_inputs: InputsByCharacterId): void {
      for (const character of characters.values()) character.applyBalance(tuning, world.timestep);
      world.step();
      tick++;
    },

    snapshot(): Snapshot {
      return {
        tick,
        bodies: bodies.map(({ spec, body }) => bodyPose(spec.id, { kind: 'sphere', radius: spec.radius }, body)),
        characters: [...characters.values()].map((c) => c.snapshot()),
        events: [],
      };
    },
  };
}
