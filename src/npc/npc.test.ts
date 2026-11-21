import { describe, expect, it } from 'vitest';
import { createSimulation, type Simulation, type Vec3 } from '../sim';
import { facing, handState, ONE_SECOND, partPose, stunOf } from '../sim/test-support';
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

describe('NPC fighting', () => {
  it('in range, it taps Punches at a human rhythm, using both Hands, and never Grabs', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'npc', position: { x: 0, y: 0, z: 0 } });
    sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 0.8 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 3 });

    // Each Punch, in order: which Hand threw it (each time a Hand goes into 'punching').
    const thrownBy: string[] = [];
    const was = { left: 'idle', right: 'idle' };
    let grabbed = false;
    for (let i = 0; i < 4 * ONE_SECOND; i++) {
      runNpcs(sim, [npc], 1);
      for (const side of ['left', 'right'] as const) {
        const state = handState(sim, 'npc', side).state;
        if (state === 'punching' && was[side] !== 'punching') thrownBy.push(side);
        if (state === 'grabbing') grabbed = true;
        was[side] = state;
      }
    }

    // About two to three a second...
    expect(thrownBy.length).toBeGreaterThanOrEqual(7);
    expect(thrownBy.length).toBeLessThanOrEqual(13);
    // ...one Hand then the other.
    for (let i = 1; i < thrownBy.length; i++) expect(thrownBy[i]).not.toBe(thrownBy[i - 1]);
    expect(grabbed).toBe(false);
  });

  it('fighting a Dummy, it Stuns it within about 20 s', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'npc', position: { x: 0, y: 0, z: 0 } });
    sim.addCharacter({ id: 'dummy', position: { x: 2, y: 0, z: 1 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 4 });

    let stunnedAfter: number | undefined;
    for (let i = 0; i < 20 * ONE_SECOND && stunnedAfter === undefined; i++) {
      runNpcs(sim, [npc], 1);
      if (stunOf(sim, 'dummy').stunned) stunnedAfter = i / ONE_SECOND;
    }

    expect(stunnedAfter).toBeDefined();
  });

  it('two NPCs close in on each other and land head impacts within about 10 s', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'a', position: { x: -1.5, y: 0, z: 0 } });
    sim.addCharacter({ id: 'b', position: { x: 1.5, y: 0, z: 0.5 } });
    const npcs = [createNpc(sim.arena, { characterId: 'a', seed: 5 }), createNpc(sim.arena, { characterId: 'b', seed: 6 })];

    // A head impact taken while the other NPC is Punching: a Punch that landed.
    const punching = (id: string) => (['left', 'right'] as const).some((side) => handState(sim, id, side).state === 'punching');
    const meters = { a: 0, b: 0 };
    let landed = false;
    for (let i = 0; i < 10 * ONE_SECOND && !landed; i++) {
      runNpcs(sim, npcs, 1);
      const now = { a: stunOf(sim, 'a').meter, b: stunOf(sim, 'b').meter };
      landed = (now.a > meters.a && punching('b')) || (now.b > meters.b && punching('a'));
      Object.assign(meters, now);
    }

    expect(landed).toBe(true);
  });

  it('with its own Stun meter high, it backs off from a Character beside it, and comes back once it has drained', async () => {
    // A ball lands on the NPC's head while it stands alone: a hard knock, but short of a Stun.
    const dropTime = 0.8;
    const sim = await createSimulation({
      testBodies: [{ id: 'ball', radius: 0.18, position: { x: 0, y: 2 + (9.81 * dropTime * dropTime) / 2, z: 0 } }],
    });
    sim.addCharacter({ id: 'npc', position: { x: 0, y: 0, z: 0 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 7 });
    knockUntilMeterHigh(sim, npc);

    // Someone turns up right beside it: it backs off rather than fighting.
    const npcAt = partPose(sim, 'npc', 'pelvis').position;
    sim.addCharacter({ id: 'dummy', position: { x: npcAt.x, y: 0, z: npcAt.z + 0.75 } });
    const gap = () => horizontalGap(partPose(sim, 'npc', 'pelvis').position, partPose(sim, 'dummy', 'pelvis').position);
    runNpcs(sim, [npc], 2 * ONE_SECOND);
    expect(gap()).toBeGreaterThan(1.3);

    // Once the meter has drained it closes in again.
    let backInRange = false;
    for (let i = 0; i < 10 * ONE_SECOND && !backInRange; i++) {
      runNpcs(sim, [npc], 1);
      backInRange = gap() < 1;
    }
    expect(backInRange).toBe(true);
  });

  it('backing off with the edge behind it, it slides along rather than standing stuck by its target', async () => {
    const dropTime = 0.8;
    // Near a corner of the safe ground, with the ball on its head as before.
    const corner = { x: 8.4, y: 0, z: 8.4 };
    const sim = await createSimulation({
      testBodies: [{ id: 'ball', radius: 0.18, position: { x: corner.x, y: 2 + (9.81 * dropTime * dropTime) / 2, z: corner.z } }],
    });
    sim.addCharacter({ id: 'npc', position: corner });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 8 });
    knockUntilMeterHigh(sim, npc);

    // Someone turns up between it and the centre: straight away from them is out over the edge.
    const npcAt = partPose(sim, 'npc', 'pelvis').position;
    sim.addCharacter({ id: 'dummy', position: { x: npcAt.x - 0.55, y: 0, z: npcAt.z - 0.55 } });
    let ringOuts = 0;
    for (let i = 0; i < 3 * ONE_SECOND; i++) {
      runNpcs(sim, [npc], 1);
      ringOuts += sim.snapshot().events.filter((e) => e.kind === 'ringOut').length;
    }

    expect(ringOuts).toBe(0);
    expect(horizontalGap(partPose(sim, 'npc', 'pelvis').position, partPose(sim, 'dummy', 'pelvis').position)).toBeGreaterThan(1.3);
  });
});

/**
 * Step a lone NPC until the ball dropped on its head has filled its Stun meter well past
 * half, but short of a Stun.
 */
function knockUntilMeterHigh(sim: Simulation, npc: Npc): void {
  for (let ticks = 0; stunOf(sim, npc.characterId).meter < 0.6 && ticks < 2 * ONE_SECOND; ticks++) runNpcs(sim, [npc], 1);
  expect(stunOf(sim, npc.characterId).meter).toBeGreaterThanOrEqual(0.6);
  expect(stunOf(sim, npc.characterId).stunned).toBe(false);
}
