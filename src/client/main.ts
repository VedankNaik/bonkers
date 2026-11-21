import { createSimulation, TICK_RATE, type CharacterId, type Snapshot, type Vec3 } from '../sim';
import { startFixedTickLoop } from './fixed-tick-loop';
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
  const playerInput = createPlayerInput(window);

  startFixedTickLoop({
    tickRate: TICK_RATE,
    tick: () => {
      sim.step({ [PLAYER_ID]: playerInput.nextCommand() });
      previous = current;
      current = sim.snapshot();
    },
    render: (alpha) => view.render(previous, current, alpha),
  });
}

main().catch((error: unknown) => {
  const status = document.getElementById('status');
  if (status) status.textContent = `Failed to start: ${String(error)}`;
  throw error;
});
