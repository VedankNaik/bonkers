import { describe, expect, it } from 'vitest';
import { createSimulation, type Simulation, type Vec3 } from '../sim';
import { facing, ONE_SECOND, partPose } from '../sim/test-support';
import { createNpc, type Npc } from './index';

/** Step the sim with the given NPCs choosing their own inputs from each tick's snapshot. */
function runNpcs(sim: Simulation, npcs: readonly Npc[], ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    const snapshot = sim.snapshot();
    sim.step(Object.fromEntries(npcs.map((npc) => [npc.characterId, npc.command(snapshot)])));
  }
}

function horizontalGap(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

describe('NPC', () => {
  it('walks to fighting distance of another Character and faces it', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'npc', position: { x: 0, y: 0, z: 0 } });
    sim.addCharacter({ id: 'dummy', position: { x: 4, y: 0, z: 2 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 1 });

    runNpcs(sim, [npc], 5 * ONE_SECOND);

    const npcAt = partPose(sim, 'npc', 'pelvis').position;
    const dummyAt = partPose(sim, 'dummy', 'pelvis').position;
    // Close enough to fight, not walking into it.
    expect(horizontalGap(npcAt, dummyAt)).toBeGreaterThan(0.45);
    expect(horizontalGap(npcAt, dummyAt)).toBeLessThan(1);
    // Facing it, within about 30 degrees.
    const face = facing(sim, 'npc');
    const toDummy = { x: dummyAt.x - npcAt.x, z: dummyAt.z - npcAt.z };
    expect((face.x * toDummy.x + face.z * toDummy.z) / Math.hypot(toDummy.x, toDummy.z)).toBeGreaterThan(Math.cos(Math.PI / 6));
  });

  it('placed near the edge, it soon moves back toward the centre', async () => {
    const sim = await createSimulation();
    // Near a corner, inside the lip (the platform is 10 m from centre to edge).
    sim.addCharacter({ id: 'npc', position: { x: 8.8, y: 0, z: 8.8 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 1 });

    runNpcs(sim, [npc], 3 * ONE_SECOND);

    const at = partPose(sim, 'npc', 'pelvis').position;
    expect(Math.max(Math.abs(at.x), Math.abs(at.z))).toBeLessThan(8.5);
  });

  it('alone for a minute, it is never rung out', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'npc', position: { x: 8.8, y: 0, z: -8.8 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 2 });

    let ringOuts = 0;
    for (let i = 0; i < 60 * ONE_SECOND; i++) {
      runNpcs(sim, [npc], 1);
      ringOuts += sim.snapshot().events.filter((e) => e.kind === 'ringOut').length;
    }

    expect(ringOuts).toBe(0);
  });

  it('chasing a Character that stands by the edge, it stops short rather than walking off', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'npc', position: { x: 4, y: 0, z: 0 } });
    sim.addCharacter({ id: 'dummy', position: { x: 9.5, y: 0, z: 0 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 1 });

    let furthest = 0;
    for (let i = 0; i < 10 * ONE_SECOND; i++) {
      runNpcs(sim, [npc], 1);
      furthest = Math.max(furthest, partPose(sim, 'npc', 'pelvis').position.x);
    }

    expect(furthest).toBeLessThan(8.6);
    // Still closed in as far as it safely could.
    expect(partPose(sim, 'npc', 'pelvis').position.x).toBeGreaterThan(7.5);
  });

  it('plays the same way every time with the same seed, and a little differently with another', async () => {
    async function play(seed: number) {
      const sim = await createSimulation();
      sim.addCharacter({ id: 'npc', position: { x: 0, y: 0, z: 0 } });
      sim.addCharacter({ id: 'dummy', position: { x: 3, y: 0, z: 1 } });
      const npc = createNpc(sim.arena, { characterId: 'npc', seed });
      const snapshots = [];
      for (let i = 0; i < 3 * ONE_SECOND; i++) {
        runNpcs(sim, [npc], 1);
        snapshots.push(sim.snapshot());
      }
      return snapshots;
    }

    const first = await play(7);
    expect(await play(7)).toEqual(first);
    expect(await play(8)).not.toEqual(first);
  });
});
