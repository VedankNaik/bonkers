import { createSimulation, NO_INPUT, TICK_RATE, type CharacterId, type InputCommand, type Snapshot, type Vec3 } from '../sim';
import { inputCommandFor } from './camera-input';
import { startFixedTickLoop } from './fixed-tick-loop';
import { createOrbitCamera } from './orbit-camera';
import { createPlayerInput } from './player-input';
import { createSceneView } from './scene-view';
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
  // In the Orbit camera, Hands only answer once the pointer is locked: the click that locks it isn't a reach.
  const playerInput = createPlayerInput(window, view.canvas, () => document.pointerLockElement === view.canvas);
  const hint = document.getElementById('hint');
  const orbitCamera = createOrbitCamera(view.canvas, (locked) => hint?.toggleAttribute('hidden', locked));

  const playerCommand = (): InputCommand => {
    const controls = playerInput.nextControls();
    const torso = playerTorso(current);
    // The player's Character is always in the sim; without it there is nothing to steer.
    if (!torso) return NO_INPUT;
    return inputCommandFor({ mode: 'orbit', pose: orbitCamera.poseAround(torso) }, controls);
  };

  startFixedTickLoop({
    tickRate: TICK_RATE,
    tick: () => {
      sim.step({ [PLAYER_ID]: playerCommand() });
      previous = current;
      current = sim.snapshot();
    },
    render: (alpha) => view.render(previous, current, alpha, orbitCamera.poseAround),
  });
}

main().catch((error: unknown) => {
  const status = document.getElementById('status');
  if (status) status.textContent = `Failed to start: ${String(error)}`;
  throw error;
});
