import { createSimulation, TICK_RATE, type Simulation, type SimulationConfig, type Snapshot } from '../sim';
import { startFixedTickLoop } from './fixed-tick-loop';
import { createSceneView } from './scene-view';

const DEMO: SimulationConfig = {
  testBodies: [{ id: 'test-body', radius: 0.6, position: { x: 0.4, y: 9, z: -0.3 } }],
};

async function main(): Promise<void> {
  let sim: Simulation = await createSimulation(DEMO);
  let previous: Snapshot = sim.snapshot();
  let current: Snapshot = previous;

  document.getElementById('status')?.remove();
  const view = createSceneView(document.body, sim.arena);

  window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyR' || event.repeat) return;
    void createSimulation(DEMO).then((fresh) => {
      sim.dispose();
      sim = fresh;
      previous = current = sim.snapshot();
    });
  });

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
