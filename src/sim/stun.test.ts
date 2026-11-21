import { describe, expect, it } from 'vitest';
import { createSimulation, NO_INPUT, type InputCommand, type Simulation, type TestBodySpec, type Tuning, type Vec3 } from './index';
import { handState, holding, ONE_SECOND, partPose, stepFor, stunOf, UPRIGHT_HEAD_HEIGHT } from './test-support';

/** The sim's gravity (m/s^2), to time dropped balls. */
const GRAVITY = 9.81;
/** Where a Character standing at the Arena's centre has its head: about 2 m up. */
const VICTIM_HEAD: Vec3 = { x: 0, y: 2.0, z: 0 };

/**
 * A ball dropped from straight above the victim's head, high enough to land on it after
 * `seconds`. Balls dropped together fall together, so they never collide with each other.
 */
function ballOntoHead(id: string, seconds: number, radius = 0.25): TestBodySpec {
  const drop = (GRAVITY * seconds * seconds) / 2;
  return { id, radius, position: { x: VICTIM_HEAD.x, y: VICTIM_HEAD.y + drop, z: VICTIM_HEAD.z } };
}

/** The victim Grabbing a Dummy in front of it with its right Hand. */
const GRAB_DUMMY: InputCommand = holding({ x: 0, y: 1.4, z: 0.7 }, ['right']);

/**
 * A victim Grabbing a Dummy while heavy balls land on its head one after another, stepped
 * until it is Stunned (or 3 s pass). Returns the sim, with the victim just Stunned.
 */
async function victimStunnedWhileGrabbing(tuning: Partial<Tuning>): Promise<Simulation> {
  const sim = await createSimulation({
    tuning,
    testBodies: [1.2, 1.3, 1.4, 1.5, 1.6].map((seconds, i) => ballOntoHead(`ball${i}`, seconds)),
  });
  sim.addCharacter({ id: 'victim', position: { x: 0, y: 0, z: 0 } });
  sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 0.7 } });

  stepFor(sim, ONE_SECOND, { victim: GRAB_DUMMY });
  expect(handState(sim, 'victim', 'right').state).toBe('grabbing');
  expect(stunOf(sim, 'victim').stunned).toBe(false);

  for (let ticks = 0; !stunOf(sim, 'victim').stunned && ticks < 2 * ONE_SECOND; ticks++) sim.step({ victim: GRAB_DUMMY });
  return sim;
}

describe('Stun', () => {
  it('repeated hard head impacts Stun a Character: limp, Grabs released, input ignored; then it recovers and stands', async () => {
    const sim = await victimStunnedWhileGrabbing({ stunDuration: 1.5 });
    expect(stunOf(sim, 'victim')).toEqual({ meter: 1, stunned: true });
    expect(handState(sim, 'victim', 'right')).toEqual({ state: 'idle' });

    // Limp: the pelvis drops, and keeping the button held doesn't Grab again.
    let lowestPelvis = Infinity;
    for (let i = 0; i < ONE_SECOND; i++) {
      sim.step({ victim: GRAB_DUMMY });
      lowestPelvis = Math.min(lowestPelvis, partPose(sim, 'victim', 'pelvis').position.y);
      expect(handState(sim, 'victim', 'right')).toEqual({ state: 'idle' });
    }
    expect(lowestPelvis).toBeLessThan(0.5);

    // After the Stun duration it recovers, its meter empty, and stands back up.
    stepFor(sim, 3 * ONE_SECOND);
    expect(stunOf(sim, 'victim')).toEqual({ meter: 0, stunned: false });
    expect(partPose(sim, 'victim', 'head').position.y).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
  });

  it('buttons held through a Stun do nothing on recovery until pressed afresh: no jump, no Punch', async () => {
    const stunDuration = 1;
    /** Highest the pelvis gets after recovering, having held the Hand button (and maybe jump) through the Stun. */
    async function highestPelvisAfterRecovery(jumpHeld: boolean): Promise<number> {
      const sim = await victimStunnedWhileGrabbing({ stunDuration });
      // Hold the buttons right through the Stun and a moment past it.
      for (let i = 0; i < stunDuration * ONE_SECOND + 5; i++) sim.step({ victim: { ...GRAB_DUMMY, jump: jumpHeld } });
      expect(stunOf(sim, 'victim').stunned).toBe(false);
      // Then let go: a release, not a tap, so no Punch.
      let highest = -Infinity;
      for (let i = 0; i < ONE_SECOND; i++) {
        sim.step({ victim: NO_INPUT });
        expect(handState(sim, 'victim', 'right').state).not.toBe('punching');
        highest = Math.max(highest, partPose(sim, 'victim', 'pelvis').position.y);
      }
      return highest;
    }

    // Getting back up moves the body the same whether or not jump was held: no jump happened.
    expect(await highestPelvisAfterRecovery(true)).toBeCloseTo(await highestPelvisAfterRecovery(false), 2);
  });

  it('raise-hands held through a Stun does nothing on recovery until pressed afresh', async () => {
    const stunDuration = 1;
    const sim = await victimStunnedWhileGrabbing({ stunDuration });
    const raising: InputCommand = { ...NO_INPUT, raiseHands: true };

    // Hold raise-hands through the Stun and well past it: the Hands stay down.
    stepFor(sim, (stunDuration + 1) * ONE_SECOND, { victim: raising });
    expect(stunOf(sim, 'victim').stunned).toBe(false);
    const head = partPose(sim, 'victim', 'head').position.y;
    expect(partPose(sim, 'victim', 'rightForearm').position.y).toBeLessThan(head);

    // Let go and raise afresh: up they go.
    sim.step({ victim: NO_INPUT });
    stepFor(sim, ONE_SECOND, { victim: raising });
    expect(partPose(sim, 'victim', 'rightForearm').position.y).toBeGreaterThan(partPose(sim, 'victim', 'head').position.y);
  });

  it('the Stun meter drains when impacts stop', async () => {
    // One small ball landing on a Dummy's head: a knock, but not enough to Stun.
    const sim = await createSimulation({
      tuning: { stunThreshold: 1, stunDrain: 0.15 },
      testBodies: [ballOntoHead('pebble', 0.6, 0.18)],
    });
    sim.addCharacter({ id: 'victim', position: { x: 0, y: 0, z: 0 } });

    // Step until the knock lands.
    for (let ticks = 0; stunOf(sim, 'victim').meter === 0 && ticks < ONE_SECOND; ticks++) sim.step({});
    const afterKnock = stunOf(sim, 'victim').meter;
    expect(afterKnock).toBeGreaterThan(0);
    expect(stunOf(sim, 'victim').stunned).toBe(false);

    stepFor(sim, ONE_SECOND);
    expect(stunOf(sim, 'victim').meter).toBeLessThan(afterKnock);
    // Drained right out well within the time a full meter takes (1 / 0.15 ≈ 7 s).
    stepFor(sim, 8 * ONE_SECOND);
    expect(stunOf(sim, 'victim').meter).toBe(0);
  });
});
