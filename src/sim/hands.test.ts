import { describe, expect, it } from 'vitest';
import {
  createSimulation,
  NO_INPUT,
  type InputCommand,
  type Simulation,
  type SimulationConfig,
  type Tuning,
  type Vec3,
} from './index';
import { ballsToStun, facingPair, handState, holding, ONE_SECOND, partPose, stepFor, stunOf, UPRIGHT_HEAD_HEIGHT } from './test-support';

/** A grabber at the Arena's centre facing +z, with a Dummy standing just in front of it. */
function grabberFacingDummy() {
  return facingPair('grabber', 'dummy', 0.9);
}

const DUMMY_CHEST: Vec3 = { x: 0, y: 1.4, z: 0.9 };

describe('Grab', () => {
  it('Hands are idle while their buttons are not held', async () => {
    const sim = await grabberFacingDummy();

    expect(handState(sim, 'grabber', 'left')).toEqual({ state: 'idle' });
    expect(handState(sim, 'grabber', 'right')).toEqual({ state: 'idle' });
  });

  it('holding a Hand into another Character grabs it; releasing the button ends the Grab', async () => {
    const sim = await grabberFacingDummy();

    sim.step({ grabber: holding(DUMMY_CHEST, ['right']) });
    expect(handState(sim, 'grabber', 'right').state).toBe('reaching');

    stepFor(sim, ONE_SECOND, { grabber: holding(DUMMY_CHEST, ['right']) });
    expect(handState(sim, 'grabber', 'right')).toMatchObject({
      state: 'grabbing',
      grabbed: { kind: 'character', characterId: 'dummy' },
    });
    expect(handState(sim, 'grabber', 'left')).toEqual({ state: 'idle' });

    sim.step({ grabber: NO_INPUT });
    expect(handState(sim, 'grabber', 'right')).toEqual({ state: 'idle' });
  });

  it('both Hands can hold at once, and a held Character is dragged along until released', async () => {
    const sim = await grabberFacingDummy();
    const bothHands = holding(DUMMY_CHEST, ['left', 'right']);
    stepFor(sim, ONE_SECOND, { grabber: bothHands });
    for (const side of ['left', 'right'] as const) {
      expect(handState(sim, 'grabber', side)).toMatchObject({ state: 'grabbing', grabbed: { kind: 'character', characterId: 'dummy' } });
    }

    // Walk backward (away from the Dummy) while holding on, with the Aim point following along.
    const dummyBefore = partPose(sim, 'dummy', 'pelvis').position;
    for (let i = 0; i < 1.5 * ONE_SECOND; i++) {
      const chest = partPose(sim, 'dummy', 'torso').position;
      sim.step({ grabber: { ...holding(chest, ['left', 'right']), move: { x: 0, y: 0, z: -1 } } });
    }
    const dummyDragged = partPose(sim, 'dummy', 'pelvis').position;
    expect(dummyBefore.z - dummyDragged.z).toBeGreaterThan(0.5);

    // Let go and keep walking: the Dummy stays behind.
    const grabberAtRelease = partPose(sim, 'grabber', 'pelvis').position;
    stepFor(sim, 1.5 * ONE_SECOND, { grabber: { ...NO_INPUT, move: { x: 0, y: 0, z: -1 } } });
    const grabberLater = partPose(sim, 'grabber', 'pelvis').position;
    const dummyLater = partPose(sim, 'dummy', 'pelvis').position;
    expect(grabberAtRelease.z - grabberLater.z).toBeGreaterThan(1);
    expect(Math.abs(dummyLater.z - dummyDragged.z)).toBeLessThan(0.5);
  });
});

describe('reaching', () => {
  it('ignores a malformed Aim point rather than breaking the physics', async () => {
    const sim = await grabberFacingDummy();

    stepFor(sim, ONE_SECOND, { grabber: holding({ x: Number.NaN, y: 1, z: Number.POSITIVE_INFINITY }, ['left', 'right']) });

    const hand = partPose(sim, 'grabber', 'rightForearm').position;
    expect(Number.isFinite(hand.x) && Number.isFinite(hand.y) && Number.isFinite(hand.z)).toBe(true);
    expect(partPose(sim, 'grabber', 'head').position.y).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
  });
});

describe('throwing', () => {
  it('a Character lifted and carried keeps its momentum when let go: no boost, no sudden stop', async () => {
    const sim = await grabberFacingDummy();
    stepFor(sim, ONE_SECOND, { grabber: holding(DUMMY_CHEST, ['left', 'right']) });
    // Lift the Dummy off its feet, then walk forward carrying it.
    const overhead = () => {
      const grabber = partPose(sim, 'grabber', 'torso').position;
      return holding({ x: grabber.x, y: 2.6, z: grabber.z + 0.7 }, ['left', 'right']);
    };
    for (let i = 0; i < ONE_SECOND; i++) sim.step({ grabber: overhead() });
    for (let i = 0; i < 1.5 * ONE_SECOND; i++) sim.step({ grabber: { ...overhead(), move: { x: 0, y: 0, z: 1 } } });
    expect(handState(sim, 'grabber', 'left').state).toBe('grabbing');
    const atRelease = partPose(sim, 'dummy', 'pelvis').position;

    // Let go and stand still: the Dummy flies on ahead before landing.
    let furthest = atRelease.z;
    for (let i = 0; i < ONE_SECOND; i++) {
      sim.step({ grabber: NO_INPUT });
      furthest = Math.max(furthest, partPose(sim, 'dummy', 'pelvis').position.z);
    }
    expect(furthest - atRelease.z).toBeGreaterThan(0.7);
  });
});

describe('hanging from the ledge', () => {
  /**
   * A Character hanging off the Arena's -z edge, facing the lip's outer face (Characters are
   * built facing +z) with its feet below the platform top and both Hands Grabbing the lip.
   */
  async function hangingFromTheLip(config: SimulationConfig = {}) {
    const sim = await createSimulation(config);
    const edge = sim.arena.boxes.find((b) => b.kind === 'platform')?.halfExtents.z ?? 0;
    sim.addCharacter({ id: 'hanger', position: { x: 0, y: -0.6, z: -edge - 0.45 } });
    // Just inside the lip's outer face, near its top.
    const hang = holding({ x: 0, y: 0.15, z: -edge + 0.1 }, ['left', 'right']);
    const ringOuts = ringOutsDuring(sim, ONE_SECOND, hang);
    return { sim, edge, hang, ringOuts };
  }

  function ringOutsDuring(sim: Simulation, ticks: number, input: InputCommand | (() => InputCommand)): number {
    let ringOuts = 0;
    for (let i = 0; i < ticks; i++) {
      sim.step({ hanger: typeof input === 'function' ? input() : input });
      ringOuts += sim.snapshot().events.filter((e) => e.kind === 'ringOut').length;
    }
    return ringOuts;
  }

  /** Aiming the Hands below the torso and out over the drop: pulls the body up toward the Hands. */
  function pullingUp(sim: Simulation, outward: number): InputCommand {
    const torso = partPose(sim, 'hanger', 'torso').position;
    return holding({ x: torso.x, y: torso.y - 1.5, z: torso.z - outward }, ['left', 'right']);
  }

  /** Highest the pelvis rises above where it starts, over the given ticks after one jump press. */
  function riseFromJump(sim: Simulation, hang: InputCommand, ticks: number): number {
    const start = partPose(sim, 'hanger', 'pelvis').position.y;
    let highest = start;
    sim.step({ hanger: { ...hang, jump: true } });
    for (let i = 0; i < ticks; i++) {
      sim.step({ hanger: hang });
      highest = Math.max(highest, partPose(sim, 'hanger', 'pelvis').position.y);
    }
    return highest - start;
  }

  it('a Character hanging from the lip below the edge is not rung out', async () => {
    const { sim, edge, hang, ringOuts } = await hangingFromTheLip();

    expect(ringOuts + ringOutsDuring(sim, 5 * ONE_SECOND, hang)).toBe(0);
    for (const side of ['left', 'right'] as const) {
      expect(handState(sim, 'hanger', side)).toEqual({ state: 'grabbing', grabbed: { kind: 'arena', part: 'lip' } });
    }
    // Hanging off the side, below the platform top.
    const pelvis = partPose(sim, 'hanger', 'pelvis').position;
    expect(pelvis.z).toBeLessThan(-edge);
    expect(pelvis.y).toBeLessThan(0);
  });

  it('hanging on, it does not twist round to face an Aim point off to the side', async () => {
    const { sim, hang } = await hangingFromTheLip();
    const facingWall = () => {
      const q = partPose(sim, 'hanger', 'torso').rotation;
      // The torso's local +z, flattened: hanging off the -z edge facing the lip, it points +z.
      return 1 - 2 * (q.x * q.x + q.y * q.y);
    };

    stepFor(sim, 2 * ONE_SECOND, { hanger: { ...hang, aimPoint: { x: 20, y: 0, z: -10 }, faceAimPoint: true } });

    expect(facingWall()).toBeGreaterThan(Math.cos((30 * Math.PI) / 180));
  });

  it('letting go of the lip drops the Character to a Ring-out', async () => {
    const { sim } = await hangingFromTheLip();

    expect(ringOutsDuring(sim, 3 * ONE_SECOND, NO_INPUT)).toBe(1);
  });

  it("a Grab weaker than the Character's weight slips off the lip", async () => {
    const { sim, hang, ringOuts } = await hangingFromTheLip({ tuning: { grabStrength: 0.2 } });

    expect(ringOuts + ringOutsDuring(sim, 3 * ONE_SECOND, hang)).toBe(1);
  });

  it('jumping while Grabbing the lip pushes the Character up off it, once per Grab', async () => {
    const { sim, hang } = await hangingFromTheLip();

    expect(riseFromJump(sim, hang, ONE_SECOND / 2)).toBeGreaterThan(0.25);
    stepFor(sim, ONE_SECOND, { hanger: hang });
    expect(riseFromJump(sim, hang, ONE_SECOND / 2)).toBeLessThan(0.1);
  });

  it('pulling up, jumping and letting go as the hips reach the edge climbs back onto the Arena', async () => {
    const { sim, edge, ringOuts } = await hangingFromTheLip();
    const towardArena = { x: 0, y: 0, z: 1 };

    let climbRingOuts = ringOuts + ringOutsDuring(sim, 2 * ONE_SECOND, () => pullingUp(sim, 0.5));
    // Jump and keep pulling until the hips come up level with the platform top (y = 0), then
    // let go so the rest of the jump carries the body up over the lip, and walk in.
    sim.step({ hanger: { ...pullingUp(sim, 0.8), jump: true, move: towardArena } });
    for (let i = 0; i < ONE_SECOND && partPose(sim, 'hanger', 'pelvis').position.y < -0.1; i++) {
      sim.step({ hanger: { ...pullingUp(sim, 0.8), move: towardArena } });
    }
    climbRingOuts += ringOutsDuring(sim, 2 * ONE_SECOND, { ...NO_INPUT, move: towardArena });

    expect(climbRingOuts).toBe(0);
    const pelvis = partPose(sim, 'hanger', 'pelvis').position;
    expect(pelvis.z).toBeGreaterThan(-edge + 0.5);
    expect(pelvis.y).toBeGreaterThan(0.6);
  });
});

describe('raising the Hands', () => {
  it('raise-hands lifts both Hands overhead, and they come back down when it stops', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'raiser', position: { x: 0, y: 0, z: 0 } });
    stepFor(sim, ONE_SECOND / 2);

    stepFor(sim, ONE_SECOND, { raiser: { ...NO_INPUT, aimPoint: { x: 0, y: 1.5, z: 3 }, raiseHands: true } });
    const head = partPose(sim, 'raiser', 'head').position.y;
    for (const forearm of ['leftForearm', 'rightForearm'] as const) {
      expect(partPose(sim, 'raiser', forearm).position.y, forearm).toBeGreaterThan(head);
    }

    stepFor(sim, 2 * ONE_SECOND);
    for (const forearm of ['leftForearm', 'rightForearm'] as const) {
      expect(partPose(sim, 'raiser', forearm).position.y, forearm).toBeLessThan(partPose(sim, 'raiser', 'torso').position.y);
    }
  });

  it('with the Hands raised, a held Hand reaches overhead too, not toward the Aim point', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'raiser', position: { x: 0, y: 0, z: 0 } });
    stepFor(sim, ONE_SECOND / 2);

    const lowInFront = { x: 0, y: 0.5, z: 1.5 };
    stepFor(sim, ONE_SECOND, { raiser: { ...holding(lowInFront, ['right']), raiseHands: true } });

    expect(handState(sim, 'raiser', 'right').state).toBe('reaching');
    expect(partPose(sim, 'raiser', 'rightForearm').position.y).toBeGreaterThan(partPose(sim, 'raiser', 'head').position.y);
  });
});

/** A Dummy at z = 1, Stunned by balls dropped on its head (for `stunDuration`) and lying on the floor, beside a grabber at the centre. */
async function grabberBesideLyingDummy(tuning: Partial<Tuning> = {}): Promise<Simulation> {
  const sim = await createSimulation({
    tuning: { stunDuration: 8, ...tuning },
    testBodies: ballsToStun({ x: 0, y: 0, z: 1 }),
  });
  sim.addCharacter({ id: 'grabber', position: { x: 0, y: 0, z: 0 } });
  sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 1 } });
  for (let i = 0; i < 3 * ONE_SECOND && !stunOf(sim, 'dummy').stunned; i++) sim.step({});
  expect(stunOf(sim, 'dummy').stunned).toBe(true);
  stepFor(sim, ONE_SECOND);
  expect(partPose(sim, 'dummy', 'torso').position.y).toBeLessThan(0.6);
  return sim;
}

/** Step up to the lying Dummy, both Hands held at its torso, as a player would, for `ticks`. */
function stepUpAndGrab(sim: Simulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    const torso = partPose(sim, 'dummy', 'torso').position;
    const at = partPose(sim, 'grabber', 'pelvis').position;
    const toward = { x: torso.x - at.x, y: 0, z: torso.z - at.z };
    const gap = Math.hypot(toward.x, toward.z);
    const move = gap > 0.5 ? { x: toward.x / gap, y: 0, z: toward.z / gap } : { x: 0, y: 0, z: 0 };
    sim.step({ grabber: { ...holding(torso, ['left', 'right']), faceAimPoint: true, move } });
  }
}

describe('bending over to reach low', () => {
  it('holding its Hands at a Character lying on the floor, it bends over and Grabs it; let go, it straightens up', async () => {
    const sim = await grabberBesideLyingDummy();
    stepUpAndGrab(sim, 3 * ONE_SECOND);
    const grabbed = (['left', 'right'] as const).filter((side) => handState(sim, 'grabber', side).state === 'grabbing');
    expect(grabbed.length).toBeGreaterThan(0);
    // Bent over, but still on its feet.
    expect(partPose(sim, 'grabber', 'pelvis').position.y).toBeGreaterThan(0.6);

    stepFor(sim, 2 * ONE_SECOND);
    expect(partPose(sim, 'grabber', 'head').position.y).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
  });

  it('holding a limp Character, the Hands lift it with the carry strength: strong enough, it comes up off the floor', async () => {
    async function highestLift(carryStrength: number): Promise<number> {
      const sim = await grabberBesideLyingDummy({ carryStrength });
      stepUpAndGrab(sim, 3 * ONE_SECOND);
      expect(handState(sim, 'grabber', 'left').state).toBe('grabbing');
      let highest = 0;
      for (let i = 0; i < 1.5 * ONE_SECOND; i++) {
        const at = partPose(sim, 'grabber', 'torso').position;
        // Lift: Hands up in front, above the head.
        sim.step({ grabber: { ...holding({ x: at.x, y: 2.4, z: at.z + 0.5 }, ['left', 'right']), faceAimPoint: true } });
        highest = Math.max(highest, partPose(sim, 'dummy', 'torso').position.y);
      }
      return highest;
    }

    // Torso height: lying, it is about 0.4 m up.
    expect(await highestLift(2)).toBeGreaterThan(0.9);
    expect(await highestLift(0.3)).toBeLessThan(0.65);
  });
});
