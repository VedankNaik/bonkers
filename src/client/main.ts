import { createSimulation, TICK_RATE, type SimulationConfig, type Snapshot } from '../sim';
import { startFixedTickLoop } from './fixed-tick-loop';
import { createSceneView } from './scene-view';

const STARTING_CONFIG: SimulationConfig = {
  testBodies: [{ id: 'test-body', radius: 0.6, position: { x: 0.4, y: 9, z: -0.3 } }],
};

async function main(): Promise<void> {
  const sim = await createSimulation(STARTING_CONFIG);
  let previous: Snapshot = sim.snapshot();
  let current: Snapshot = previous;

  document.getElementById('status')?.remove();
  const view = createSceneView(document.body, sim.arena);

  startFixedTickLoop({
    tickRate: TICK_RATE,
    tick: () => {
      sim.step({});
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
