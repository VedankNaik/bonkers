import { createSimulation, NO_INPUT, TICK_RATE, type BodyPose, type CharacterId, type InputCommand, type Snapshot, type Vec3 } from '../sim';
import type { AimWorld } from './aim-ray';
import { inputCommandFor, type CameraView } from './camera-input';
import { ARENA_CAMERA, cameraYaw, orbitCameraPlacement, type CameraPlacement } from './cameras';
import { createCameraModeSwitch, type CameraMode } from './camera-mode';
import { startFixedTickLoop } from './fixed-tick-loop';
import { createOrbitCamera } from './orbit-camera';
import { createPlayerInput } from './player-input';
import { createSceneView, type CameraFor, type ScreenPoint } from './scene-view';
import { createTuningPanel, type Editable } from './tuning-panel';
import { isGameKeyPress } from './keys';
import { createSimulationMode, DEFAULT_NPC_TUNING, type NpcTuning } from '../npc';
// PROTOTYPE: plush Character looks (branch prototype/plush-characters).
import { mountLookSwitcher, readLookChoice } from './plush-prototype/switcher';

const PLAYER_ID: CharacterId = 'player';
const PLAYER_SPAWN: Vec3 = { x: 0, y: 0, z: 0 };
const STARTING_DUMMIES = 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Dummy spawn rings, all clear of the player at the centre and inside the 10 m Arena edge. */
const DUMMY_RINGS = [3, 4.5, 6, 7.5];
const DUMMIES_PER_RING = 8;

/**
 * Dummies stand on rings around the player, spaced by the golden angle so neighbours stay
 * apart; past the outermost ring, spawns wrap back inward.
 */
function dummySpawn(index: number): Vec3 {
  const angle = Math.PI + index * GOLDEN_ANGLE;
  const ring = DUMMY_RINGS[Math.floor(index / DUMMIES_PER_RING) % DUMMY_RINGS.length] ?? 0;
  return { x: Math.sin(angle) * ring, y: 0, z: Math.cos(angle) * ring };
}

/** The player Character's torso in a snapshot: what the player's camera views are built around. */
function playerTorso(snapshot: Snapshot) {
  return snapshot.characters.find((c) => c.id === PLAYER_ID)?.bodies.find((b) => b.part === 'torso');
}

/** What a camera's aiming ray can land on: the Arena and every body but the player's own. */
function aimWorld(snapshot: Snapshot, arena: AimWorld['arena']): AimWorld {
  const others = snapshot.characters.filter((c) => c.id !== PLAYER_ID).flatMap((c) => c.bodies);
  return { arena, bodies: [...snapshot.bodies, ...others] };
}

/** How each camera mode works in the client. */
interface CameraModeBehaviour {
  /** The controls hint shown in this mode. */
  readonly hint: string;
  /** Whether the mode locks the pointer (so Hands only answer once it is locked). */
  readonly locksPointer: boolean;
  /** The camera, for translating this tick's controls into an input command. */
  view(torso: Pick<BodyPose, 'position'>): CameraView;
  /** Where to draw from, given the focus Character's interpolated torso (undefined if it is missing). */
  placement(torso: Pick<BodyPose, 'position'> | undefined): CameraPlacement | undefined;
}

async function main(): Promise<void> {
  const sim = await createSimulation();
  sim.addCharacter({ id: PLAYER_ID, position: PLAYER_SPAWN });

  const dummyIds: CharacterId[] = [];
  let dummiesEverAdded = 0;
  const addDummy = () => {
    const id = `dummy-${dummiesEverAdded}`;
    sim.addCharacter({ id, position: dummySpawn(dummyIds.length) });
    dummyIds.push(id);
    dummiesEverAdded++;
  };
  const removeDummy = () => {
    const id = dummyIds.pop();
    if (id !== undefined) sim.removeCharacter(id);
  };
  for (let i = 0; i < STARTING_DUMMIES; i++) addDummy();

  let previous: Snapshot = sim.snapshot();
  let current: Snapshot = previous;

  document.getElementById('status')?.remove();
  const look = readLookChoice();
  const view = createSceneView(document.body, sim.arena, { playerCharacterId: PLAYER_ID, look });
  mountLookSwitcher(look, () => view.stats());
  // Simulation mode: every Dummy fights as an NPC, and the player can hand their own Character over too.
  const npcTuning: Editable<NpcTuning> = { ...DEFAULT_NPC_TUNING };
  const simulationMode = createSimulationMode(sim.arena, { playerId: PLAYER_ID, npcTuning: () => npcTuning });
  /** While watching (handed over), the Character the Orbit camera follows; undefined for the Arena camera. */
  let followId: CharacterId | undefined;

  createTuningPanel({ sim, npcTuning, addDummy, removeDummy, dummyCount: () => dummyIds.length });
  const hint = document.getElementById('hint');
  // The Orbit camera's Aim point is under the screen centre: mark it while looking around.
  const crosshair = document.getElementById('crosshair');
  const cameraMode = createCameraModeSwitch(window, () => {
    // Choosing a camera while following someone stops following.
    followId = undefined;
    refresh();
  });
  const orbitCamera = createOrbitCamera(view.canvas, () => refresh());

  // Where the cursor last was over the view, for the Arena camera's Aim point. Kept when the
  // cursor leaves, so a held Hand doesn't swing off toward the Arena's centre.
  let cursor: ScreenPoint | undefined;
  view.canvas.addEventListener('mousemove', (event) => (cursor = view.screenPointOf(event)));

  const modes: Readonly<Record<CameraMode, CameraModeBehaviour>> = {
    orbit: {
      hint: 'Click to look around and aim with the crosshair · WASD move · Space jump · Left/right mouse: tap to Punch, hold to Grab · R respawn · C Arena camera · Esc frees the mouse',
      locksPointer: true,
      view: (torso) => ({ mode: 'orbit', pose: orbitCamera.poseAround(torso), world: aimWorld(current, sim.arena) }),
      placement: (torso) => (torso ? orbitCameraPlacement(orbitCamera.poseAround(torso)) : undefined),
    },
    arena: {
      hint: 'Point to aim · WASD move · Space jump · Left/right mouse: tap to Punch, hold to Grab · Shift raise Hands · R respawn · C Orbit camera',
      locksPointer: false,
      view: () => ({
        mode: 'arena',
        yaw: cameraYaw(ARENA_CAMERA),
        cursorRay: cursor ? view.rayThrough(cursor, ARENA_CAMERA) : undefined,
        world: aimWorld(current, sim.arena),
      }),
      placement: () => ARENA_CAMERA,
    },
  };
  const pointerLocked = () => document.pointerLockElement === view.canvas;
  /** The camera in use: the Orbit camera while following someone, else the player's choice. */
  const viewMode = (): CameraMode => (followId === undefined ? cameraMode.mode : 'orbit');

  /** What Simulation mode adds to the controls hint. */
  function simulationHint(): string {
    if (!simulationMode.on) return 'B Simulation mode';
    const handOver = simulationMode.playerHandedOver ? 'N take your Character back · F follow next' : 'N let an NPC play you';
    return `Simulation mode: NPCs fight · B leave · ${handOver}`;
  }

  /**
   * Switch the Orbit camera's mouse look on or off, and show the hint (while the pointer is free)
   * or the crosshair (while it is locked).
   */
  function refresh(): void {
    const behaviour = modes[viewMode()];
    orbitCamera.setActive(behaviour.locksPointer);
    const lookingAround = behaviour.locksPointer && pointerLocked();
    crosshair?.toggleAttribute('hidden', !lookingAround);
    if (!hint) return;
    hint.textContent = `${simulationHint()} · ${behaviour.hint}`;
    hint.toggleAttribute('hidden', lookingAround);
  }
  refresh();

  window.addEventListener('keydown', (event) => {
    if (isGameKeyPress(event, 'KeyB')) {
      // Into Simulation mode on the Arena camera; out of it (the player's Character back), on the
      // camera the player has chosen, which entering didn't change.
      if (!simulationMode.on) {
        simulationMode.setOn(true);
        cameraMode.show('arena');
      } else {
        simulationMode.setOn(false);
        followId = undefined;
        cameraMode.show(cameraMode.chosen);
      }
    } else if (isGameKeyPress(event, 'KeyN') && simulationMode.on) {
      simulationMode.setPlayerHandedOver(!simulationMode.playerHandedOver);
      if (!simulationMode.playerHandedOver) followId = undefined;
    } else if (isGameKeyPress(event, 'KeyF') && simulationMode.playerHandedOver) {
      // Follow the next Character in turn, then back to the Arena camera.
      const ids = current.characters.map((c) => c.id);
      const next = followId === undefined ? 0 : ids.indexOf(followId) + 1;
      followId = ids[next];
    } else {
      return;
    }
    refresh();
  });

  // Where the mode locks the pointer, Hands only answer once it is locked: the click that locks
  // it isn't a reach. The Arena camera never locks it, so every click on the view counts.
  const playerInput = createPlayerInput(window, view.canvas, () => !modes[viewMode()].locksPointer || pointerLocked());

  const playerCommand = (): InputCommand => {
    const controls = playerInput.nextControls();
    const torso = playerTorso(current);
    // The player's Character is always in the sim; without it there is nothing to steer.
    if (!torso) return NO_INPUT;
    return inputCommandFor(modes[viewMode()].view(torso), controls);
  };

  const cameraFor: CameraFor = (torso) => modes[viewMode()].placement(torso);

  startFixedTickLoop({
    tickRate: TICK_RATE,
    tick: () => {
      sim.step(simulationMode.inputs(current, playerCommand()));
      previous = current;
      current = sim.snapshot();
      // The followed Character was removed: back to the Arena camera.
      if (followId !== undefined && !current.characters.some((c) => c.id === followId)) {
        followId = undefined;
        refresh();
      }
    },
    render: (alpha) => view.render(previous, current, alpha, cameraFor, followId ?? PLAYER_ID),
  });
}

main().catch((error: unknown) => {
  const status = document.getElementById('status');
  if (status) status.textContent = `Failed to start: ${String(error)}`;
  throw error;
});
