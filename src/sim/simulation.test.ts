import { describe, expect, it } from 'vitest';
import { createSimulation, TICK_RATE, type Simulation, type SimulationConfig } from './index';

const ONE_SECOND = TICK_RATE;

function stepFor(sim: Simulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.step({});
}

function bodyPose(sim: Simulation, id: string) {
  const body = sim.snapshot().bodies.find((b) => b.id === id);
  if (!body) throw new Error(`no body ${id} in snapshot`);
  return body;
}

describe('fixed tick', () => {
  it('each step advances exactly one 1/60 s tick', async () => {
    const sim = await createSimulation({
      testBodies: [{ id: 'ball', radius: 0.5, position: { x: 0, y: 100, z: 0 } }],
    });

    stepFor(sim, 30);

    // Free fall from rest for 0.5 s: d = g t^2 / 2 ≈ 1.23 m (integrator error well under 5 cm).
    expect(sim.snapshot().tick).toBe(30);
    expect(100 - bodyPose(sim, 'ball').position.y).toBeCloseTo(0.5 * 9.81 * 0.5 ** 2, 1);
  });
});

describe('Arena', () => {
  it('a dropped body comes to rest on the Arena', async () => {
    const config: SimulationConfig = {
      testBodies: [{ id: 'ball', radius: 0.5, position: { x: 0, y: 5, z: 0 } }],
    };
    const sim = await createSimulation(config);

    stepFor(sim, 5 * ONE_SECOND);

    const before = bodyPose(sim, 'ball').position;
    stepFor(sim, ONE_SECOND);
    const after = bodyPose(sim, 'ball').position;

    // Resting on the platform top (y = 0): centre one radius above it, and not moving.
    expect(after.y).toBeCloseTo(0.5, 1);
    expect(Math.abs(after.y - before.y)).toBeLessThan(0.01);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.01);
  });

  it('has a raised lip along its edge that a body can rest on', async () => {
    const sim = await createSimulation();
    const lip = sim.arena.boxes.find((b) => b.kind === 'lip');
    if (!lip) throw new Error('Arena has no lip');
    const lipTop = lip.center.y + lip.halfExtents.y;
    expect(lipTop).toBeGreaterThan(0);

    const onLip = await createSimulation({
      testBodies: [{ id: 'ball', radius: 0.1, position: { x: lip.center.x, y: 3, z: lip.center.z } }],
    });
    stepFor(onLip, 3 * ONE_SECOND);

    expect(bodyPose(onLip, 'ball').position.y).toBeCloseTo(lipTop + 0.1, 1);
  });

  it('floats over empty space: a body dropped beside it falls below the Kill height', async () => {
    const sim = await createSimulation({
      testBodies: [{ id: 'ball', radius: 0.5, position: { x: 50, y: 5, z: 0 } }],
    });
    expect(sim.arena.killHeight).toBeLessThan(0);

    stepFor(sim, 5 * ONE_SECOND);

    expect(bodyPose(sim, 'ball').position.y).toBeLessThan(sim.arena.killHeight);
  });
});

describe('reproducibility', () => {
  it('two simulations given identical inputs produce identical snapshots', async () => {
    const config: SimulationConfig = {
      testBodies: [
        { id: 'a', radius: 0.5, position: { x: 0, y: 4, z: 0 } },
        { id: 'b', radius: 0.4, position: { x: 0.3, y: 6, z: 0.2 } },
        { id: 'c', radius: 0.3, position: { x: -0.2, y: 8, z: 0.1 } },
      ],
    };
    const first = await createSimulation(config);
    const second = await createSimulation(config);

    const firstSnapshots = [];
    const secondSnapshots = [];
    for (let i = 0; i < 3 * ONE_SECOND; i++) {
      first.step({});
      second.step({});
      firstSnapshots.push(first.snapshot());
      secondSnapshots.push(second.snapshot());
    }

    // The bodies collide with each other, so any divergence would compound.
    expect(secondSnapshots).toEqual(firstSnapshots);
  });

  it('stays reproducible with Characters knocking into each other', async () => {
    const config: SimulationConfig = {
      testBodies: [{ id: 'ball', radius: 0.25, position: { x: -1.2, y: 1.5, z: 0 }, velocity: { x: 5, y: 1, z: 0 } }],
    };
    const [first, second] = await Promise.all([createSimulation(config), createSimulation(config)]);
    for (const sim of [first, second]) {
      sim.addCharacter({ id: 'a', position: { x: 0, y: 0, z: 0 } });
      sim.addCharacter({ id: 'b', position: { x: 0.7, y: 0, z: 0.1 } });
    }

    const firstSnapshots = [];
    const secondSnapshots = [];
    for (let i = 0; i < 3 * ONE_SECOND; i++) {
      first.step({});
      second.step({});
      firstSnapshots.push(first.snapshot());
      secondSnapshots.push(second.snapshot());
    }

    expect(secondSnapshots).toEqual(firstSnapshots);
  });
});
