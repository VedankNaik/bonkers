import { createSimulation, NO_INPUT, TICK_RATE, type BodyPose, type CharacterId, type InputCommand, type Snapshot, type Vec3 } from '../sim';
import type { AimWorld } from './aim-ray';
import { inputCommandFor, type CameraView } from './camera-input';
import { ARENA_CAMERA, cameraYaw, orbitCameraPlacement, type CameraPlacement } from './cameras';
import { createCameraModeSwitch, type CameraMode } from './camera-mode';
import { startFixedTickLoop } from './fixed-tick-loop';
import { createOrbitCamera } from './orbit-camera';
import { createPlayerInput } from './player-input';
import { createSceneView, type CameraFor, type ScreenPoint } from './scene-view';
import { createTuningPanel } from './tuning-panel';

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

/** The player Character's torso in a snapshot: what the Orbit camera follows. */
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
  /** Where to draw from, given the player's interpolated torso (undefined if it is missing). */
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
  const view = createSceneView(document.body, sim.arena, { playerCharacterId: PLAYER_ID });
  createTuningPanel({ sim, addDummy, removeDummy, dummyCount: () => dummyIds.length });
  const hint = document.getElementById('hint');
  // The Orbit camera's Aim point is under the screen centre: mark it while looking around.
  const crosshair = document.getElementById('crosshair');
  const cameraMode = createCameraModeSwitch(window, showMode);
  const orbitCamera = createOrbitCamera(view.canvas, () => showMode(cameraMode.mode));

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

  /**
   * Switch the Orbit camera's mouse look on or off, and show the mode's hint (while the pointer
   * is free) or the crosshair (while it is locked).
   */
  function showMode(mode: CameraMode): void {
    const behaviour = modes[mode];
    orbitCamera.setActive(behaviour.locksPointer);
    const lookingAround = behaviour.locksPointer && pointerLocked();
    crosshair?.toggleAttribute('hidden', !lookingAround);
    if (!hint) return;
    hint.textContent = behaviour.hint;
    hint.toggleAttribute('hidden', lookingAround);
  }
  showMode(cameraMode.mode);

  // Where the mode locks the pointer, Hands only answer once it is locked: the click that locks
  // it isn't a reach. The Arena camera never locks it, so every click on the view counts.
  const playerInput = createPlayerInput(window, view.canvas, () => !modes[cameraMode.mode].locksPointer || pointerLocked());

  const playerCommand = (): InputCommand => {
    const controls = playerInput.nextControls();
    const torso = playerTorso(current);
    // The player's Character is always in the sim; without it there is nothing to steer.
    if (!torso) return NO_INPUT;
    return inputCommandFor(modes[cameraMode.mode].view(torso), controls);
  };

  const cameraFor: CameraFor = (torso) => modes[cameraMode.mode].placement(torso);

  startFixedTickLoop({
    tickRate: TICK_RATE,
    tick: () => {
      sim.step({ [PLAYER_ID]: playerCommand() });
      previous = current;
      current = sim.snapshot();
    },
    render: (alpha) => view.render(previous, current, alpha, cameraFor),
  });
}

main().catch((error: unknown) => {
  const status = document.getElementById('status');
  if (status) status.textContent = `Failed to start: ${String(error)}`;
  throw error;
});
