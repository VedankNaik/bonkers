import { describe, expect, it } from 'vitest';
import { createSimulation, type Simulation, type SimulationConfig, type Vec3 } from '../sim';
import {
  ballsToStun,
  facing,
  handState,
  handsGrabbing,
  holding,
  ONE_SECOND,
  partPose,
  punching,
  stepFor,
  stunOf,
} from '../sim/test-support';
import { createNpc, DEFAULT_NPC_TUNING, type Npc } from './index';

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

    runNpcs(sim, [npc], 4 * ONE_SECOND);
    // Facing it, on average over a second (its Punches twist it about a little).
    let facingIt = 0;
    for (let i = 0; i < ONE_SECOND; i++) {
      runNpcs(sim, [npc], 1);
      const face = facing(sim, 'npc');
      const from = partPose(sim, 'npc', 'pelvis').position;
      const to = partPose(sim, 'dummy', 'pelvis').position;
      facingIt += (face.x * (to.x - from.x) + face.z * (to.z - from.z)) / horizontalGap(from, to) / ONE_SECOND;
    }

    const npcAt = partPose(sim, 'npc', 'pelvis').position;
    const dummyAt = partPose(sim, 'dummy', 'pelvis').position;
    // Close enough to fight, not walking into it.
    expect(horizontalGap(npcAt, dummyAt)).toBeGreaterThan(0.45);
    expect(horizontalGap(npcAt, dummyAt)).toBeLessThan(1);
    // Within about 30 degrees.
    expect(facingIt).toBeGreaterThan(Math.cos(Math.PI / 6));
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

  it('going after a Character that stands by the edge, it never goes over itself', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'npc', position: { x: 4, y: 0, z: 0 } });
    sim.addCharacter({ id: 'dummy', position: { x: 9.5, y: 0, z: 0 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 1 });

    let furthest = 0;
    let npcRungOut = false;
    for (let i = 0; i < 10 * ONE_SECOND; i++) {
      runNpcs(sim, [npc], 1);
      furthest = Math.max(furthest, partPose(sim, 'npc', 'pelvis').position.x);
      npcRungOut ||= sim.snapshot().events.some((e) => e.kind === 'ringOut' && e.characterId === 'npc');
    }

    expect(npcRungOut).toBe(false);
    // Out to where it lets go of a Character it carries, at most: well short of the lip (9.6 m).
    expect(furthest).toBeLessThan(9.4);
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
    const meters = { a: 0, b: 0 };
    let landed = false;
    for (let i = 0; i < 10 * ONE_SECOND && !landed; i++) {
      runNpcs(sim, npcs, 1);
      const now = { a: stunOf(sim, 'a').meter, b: stunOf(sim, 'b').meter };
      landed = (now.a > meters.a && punching(sim, 'b')) || (now.b > meters.b && punching(sim, 'a'));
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

/**
 * A sim with a Dummy at `dummyAt`, already Stunned (for `stunDuration`) by balls dropped on its
 * head while the NPC at `npcAt` stood idle; the NPC plays from then on.
 */
async function npcBesideStunnedDummy(npcAt: Vec3, dummyAt: Vec3, stunDuration: number) {
  const sim = await createSimulation({
    tuning: { stunDuration },
    testBodies: ballsToStun(dummyAt),
  });
  sim.addCharacter({ id: 'npc', position: npcAt });
  sim.addCharacter({ id: 'dummy', position: dummyAt });
  for (let i = 0; i < 3 * ONE_SECOND && !stunOf(sim, 'dummy').stunned; i++) sim.step({});
  expect(stunOf(sim, 'dummy').stunned).toBe(true);
  return sim;
}

describe('NPC going for a Ring-out', () => {
  it('Grabs a Stunned Character with both Hands', async () => {
    const sim = await npcBesideStunnedDummy({ x: 0, y: 0, z: -2 }, { x: 0, y: 0, z: 0 }, 6);
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 9 });

    let bothGrabbing = false;
    for (let i = 0; i < 5 * ONE_SECOND && !bothGrabbing; i++) {
      runNpcs(sim, [npc], 1);
      bothGrabbing = handsGrabbing(sim, 'npc', 'dummy').length === 2;
    }

    expect(stunOf(sim, 'dummy').stunned).toBe(true);
    expect(bothGrabbing).toBe(true);
  });

  it('gets a Stunned Character over the edge within about 20 s, mostly, without going over itself', async () => {
    // Three starting positions, with a 5 s Stun: it may fumble one, but it gets most.
    const starts = [
      { npcAt: { x: 4.5, y: 0, z: 0.5 }, dummyAt: { x: 6, y: 0, z: 0 } },
      { npcAt: { x: 0, y: 0, z: -5 }, dummyAt: { x: 0.5, y: 0, z: -6.5 } },
      { npcAt: { x: -3, y: 0, z: 0 }, dummyAt: { x: -5, y: 0, z: 1 } },
    ];
    let dummiesRungOut = 0;
    for (const [i, { npcAt, dummyAt }] of starts.entries()) {
      const sim = await npcBesideStunnedDummy(npcAt, dummyAt, 5);
      const npc = createNpc(sim.arena, { characterId: 'npc', seed: 10 + i });
      const ringOuts: string[] = [];
      for (let t = 0; t < 20 * ONE_SECOND && ringOuts.length === 0; t++) {
        runNpcs(sim, [npc], 1);
        for (const event of sim.snapshot().events) if (event.kind === 'ringOut') ringOuts.push(event.characterId);
      }
      // It never goes over itself.
      expect(ringOuts).not.toContain('npc');
      if (ringOuts.includes('dummy')) dummiesRungOut++;
    }
    expect(dummiesRungOut).toBeGreaterThanOrEqual(2);
  });

  it('when its target recovers, it lets go and goes back to fighting', async () => {
    // A short Stun: it wears off while the NPC is still at work.
    const sim = await npcBesideStunnedDummy({ x: 0, y: 0, z: -1.5 }, { x: 0, y: 0, z: 0 }, 1.5);
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 14 });
    const grabbingDummy = () => handsGrabbing(sim, 'npc', 'dummy').length > 0;

    let grabbedIt = false;
    while (stunOf(sim, 'dummy').stunned) {
      runNpcs(sim, [npc], 1);
      grabbedIt ||= grabbingDummy();
    }
    expect(grabbedIt).toBe(true);

    // Back on its feet, the Dummy is fought again: let go of, and Punched.
    let punched = false;
    for (let i = 0; i < 3 * ONE_SECOND && !punched; i++) {
      runNpcs(sim, [npc], 1);
      punched = punching(sim, 'npc');
    }
    expect(punched).toBe(true);
    expect(grabbingDummy()).toBe(false);
  });
});

/**
 * A sim with a Character hanging off the Arena's -z edge at `x` along it, facing the lip's outer
 * face (Characters are built facing +z), both Hands Grabbing the lip: held there by player input
 * for `hangFor` (s) before an NPC takes over, so it takes over with the body still swinging, or
 * not.
 */
async function hangingFromTheLip(x: number, hangFor: number, config: SimulationConfig = {}) {
  const sim = await createSimulation(config);
  const platform = sim.arena.boxes.find((b) => b.kind === 'platform');
  if (!platform) throw new Error('the Arena has no platform');
  const edge = platform.halfExtents.z;
  sim.addCharacter({ id: 'npc', position: { x, y: -0.6, z: -edge - 0.45 } });
  // Just inside the lip's outer face, near its top.
  stepFor(sim, Math.round(hangFor * ONE_SECOND), { npc: holding({ x, y: 0.15, z: -edge + 0.1 }, ['left', 'right']) });
  for (const side of ['left', 'right'] as const) {
    expect(handState(sim, 'npc', side)).toEqual({ state: 'grabbing', grabbed: { kind: 'arena', part: 'lip' } });
  }
  return { sim, edge };
}

describe('NPC hanging from the lip', () => {
  it('climbs back onto the Arena within about 10 s, from most places along the edge', async () => {
    const starts = [
      { x: -6, hangFor: 1 },
      { x: -1, hangFor: 1.5 },
      { x: 3, hangFor: 0.7 },
      { x: 8, hangFor: 2 },
    ];
    let climbedBack = 0;
    for (const [i, { x, hangFor }] of starts.entries()) {
      const { sim, edge } = await hangingFromTheLip(x, hangFor);
      const npc = createNpc(sim.arena, { characterId: 'npc', seed: 20 + i });
      let rungOut = false;
      let backOn = false;
      for (let t = 0; t < 10 * ONE_SECOND && !rungOut && !backOn; t++) {
        runNpcs(sim, [npc], 1);
        rungOut = sim.snapshot().events.some((e) => e.kind === 'ringOut');
        const pelvis = partPose(sim, 'npc', 'pelvis').position;
        // Standing on the platform, in past the lip.
        backOn = pelvis.z > -edge + 0.5 && pelvis.y > 0.6;
      }
      if (backOn) climbedBack++;
    }
    expect(climbedBack).toBeGreaterThanOrEqual(3);
  });

  it('with a jump too weak to climb back, it keeps trying while still Grabbing the lip, and never lets itself fall', async () => {
    const { sim } = await hangingFromTheLip(0, 1, { tuning: { jumpSpeed: 2 } });
    const npc = createNpc(sim.arena, { characterId: 'npc', seed: 30 });
    const onTheLip = (side: 'left' | 'right') => {
      const hand = handState(sim, 'npc', side);
      return hand.state === 'grabbing' && hand.grabbed.kind === 'arena' && hand.grabbed.part === 'lip';
    };

    // Each try lifts its hips from hanging (well below the platform top) up near the top.
    let tries = 0;
    let hipsUp = false;
    // Grabbing the lip afresh with one Hand while the other stays on it: readying another push off it.
    let regrabs = 0;
    const was = { left: true, right: true };
    let rungOut = false;
    for (let t = 0; t < 15 * ONE_SECOND; t++) {
      runNpcs(sim, [npc], 1);
      rungOut ||= sim.snapshot().events.some((e) => e.kind === 'ringOut');
      const hips = partPose(sim, 'npc', 'pelvis').position.y;
      if (!hipsUp && hips > -0.4) tries++;
      if (hips > -0.4) hipsUp = true;
      else if (hips < -0.9) hipsUp = false;
      for (const [side, other] of [['left', 'right'], ['right', 'left']] as const) {
        if (!was[side] && onTheLip(side) && onTheLip(other)) regrabs++;
      }
      was.left = onTheLip('left');
      was.right = onTheLip('right');
    }

    expect(rungOut).toBe(false);
    expect(tries).toBeGreaterThanOrEqual(2);
    expect(regrabs).toBeGreaterThanOrEqual(1);
    // Still Grabbing the lip.
    expect(onTheLip('left') || onTheLip('right')).toBe(true);
  });
});

describe('NPC tuning', () => {
  /** Punches an NPC throws at a Dummy in front of it over `ticks`, with its aggression set by `aggression()` each tick. */
  async function punchesThrown(aggression: (tick: number) => number, ticks: number, from = 0): Promise<number> {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'npc', position: { x: 0, y: 0, z: 0 } });
    sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 0.65 } });
    let tick = 0;
    const npc = createNpc(sim.arena, {
      characterId: 'npc',
      seed: 3,
      tuning: () => ({ ...DEFAULT_NPC_TUNING, aggression: aggression(tick) }),
    });
    let thrown = 0;
    const was = { left: 'idle', right: 'idle' };
    for (; tick < ticks; tick++) {
      runNpcs(sim, [npc], 1);
      for (const side of ['left', 'right'] as const) {
        const state = handState(sim, 'npc', side).state;
        if (tick >= from && state === 'punching' && was[side] !== 'punching') thrown++;
        was[side] = state;
      }
    }
    return thrown;
  }

  it('a more aggressive NPC Punches faster, and turning it up mid-fight takes effect at once', async () => {
    const calm = await punchesThrown(() => 0, 4 * ONE_SECOND);
    const fierce = await punchesThrown(() => 1, 4 * ONE_SECOND);
    expect(fierce).toBeGreaterThan(calm * 1.5);

    // Calm for 2 s, then fierce: the last 2 s look like the fierce NPC's.
    const turnedUp = await punchesThrown((tick) => (tick < 2 * ONE_SECOND ? 0 : 1), 4 * ONE_SECOND, 2 * ONE_SECOND);
    expect(turnedUp).toBeGreaterThan((calm / 2) * 1.5);
  });
});
