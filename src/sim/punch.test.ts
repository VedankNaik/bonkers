import { describe, expect, it } from 'vitest';
import type { Simulation, Vec3 } from './index';
import { facingPair, handState, holding, ONE_SECOND, partPose, stepFor, stunOf } from './test-support';

/** Fighting distance: close enough for a Punch to land squarely. */
const GAP = 0.7;
const DUMMY_HEAD: Vec3 = { x: 0, y: 2.0, z: GAP };
/** A quick press and release, as a player taps a mouse button: well inside the tap time. */
const TAP_TICKS = 5;

/** A puncher at the Arena's centre facing +z, with a Dummy standing `gap` in front of it. */
function puncherFacingDummy(gap = GAP) {
  return facingPair('puncher', 'dummy', gap);
}

/**
 * Tap the puncher's right Hand at the Aim point for `tapTicks`, then let the Punch play out;
 * calls onTick after every tick.
 */
function tapAt(sim: Simulation, aimPoint: Vec3, onTick: () => void = () => {}, tapTicks = TAP_TICKS): void {
  for (let i = 0; i < tapTicks; i++) {
    sim.step({ puncher: holding(aimPoint, ['right']) });
    onTick();
  }
  for (let i = 0; i < ONE_SECOND / 2; i++) {
    sim.step({ puncher: holding(aimPoint, []) });
    onTick();
  }
}

/** Fullest the Dummy's Stun meter gets from one tap of `tapTicks`, from `gap` away, with the Aim point at `aimHeight` over the Dummy. */
async function fullestMeterFromOneTap(gap: number, tapTicks: number, aimHeight: number): Promise<number> {
  const sim = await puncherFacingDummy(gap);
  let fullest = 0;
  tapAt(sim, { x: 0, y: aimHeight, z: gap }, () => (fullest = Math.max(fullest, stunOf(sim, 'dummy').meter)), tapTicks);
  return fullest;
}

/** Walk the puncher straight at the Dummy until it is back within `gap` (or a second passes). */
function walkBackToFightingDistance(sim: Simulation, gap: number): void {
  for (let i = 0; i < ONE_SECOND; i++) {
    const puncher = partPose(sim, 'puncher', 'pelvis').position;
    const dummy = partPose(sim, 'dummy', 'pelvis').position;
    const toward = { x: dummy.x - puncher.x, y: 0, z: dummy.z - puncher.z };
    const distance = Math.hypot(toward.x, toward.z);
    if (distance <= gap) return;
    sim.step({ puncher: { ...holding(dummy, []), move: { x: toward.x / distance, y: 0, z: toward.z / distance } } });
  }
}

describe('Punch', () => {
  it('a quick tap of a Hand button Punches toward the Aim point and never Grabs', async () => {
    const sim = await puncherFacingDummy();
    const states = new Set<string>();

    for (let tap = 0; tap < 3; tap++) tapAt(sim, DUMMY_HEAD, () => states.add(handState(sim, 'puncher', 'right').state));

    expect(states).toContain('punching');
    expect(states).not.toContain('grabbing');
    expect(handState(sim, 'puncher', 'right')).toEqual({ state: 'idle' });
  });

  it('holding the same button instead reaches and Grabs', async () => {
    const sim = await puncherFacingDummy();

    stepFor(sim, ONE_SECOND, { puncher: holding(DUMMY_HEAD, ['right']) });

    expect(handState(sim, 'puncher', 'right')).toMatchObject({ state: 'grabbing', grabbed: { kind: 'character', characterId: 'dummy' } });
  });
});

describe('Stun meter', () => {
  it('starts empty, and a Punch to the head fills it', async () => {
    const sim = await puncherFacingDummy();
    expect(stunOf(sim, 'dummy')).toEqual({ meter: 0, stunned: false });

    let fullest = 0;
    tapAt(sim, DUMMY_HEAD, () => (fullest = Math.max(fullest, stunOf(sim, 'dummy').meter)));

    expect(fullest).toBeGreaterThan(0);
    // Nothing struck the puncher's own head.
    expect(stunOf(sim, 'puncher').meter).toBe(0);
  });
});

describe('landing head Punches', () => {
  it('a tap at the head lands, whatever the tap length or fighting distance', async () => {
    for (const gap of [0.6, 0.7, 0.8]) {
      for (const tapTicks of [3, 5, 8]) {
        expect(await fullestMeterFromOneTap(gap, tapTicks, DUMMY_HEAD.y), `gap ${gap} m, ${tapTicks}-tick tap`).toBeGreaterThan(0);
      }
    }
  });

  it('aiming just under the head, at the neck (where the Orbit camera tends to aim), still lands on the head', async () => {
    const neck = DUMMY_HEAD.y - 0.3;
    for (const gap of [0.6, 0.7, 0.8]) {
      expect(await fullestMeterFromOneTap(gap, TAP_TICKS, neck), `gap ${gap} m`).toBeGreaterThan(0);
    }
  });

  it("aiming roughly at someone, even at their chest, still Punches their head", async () => {
    const chest = 1.4;
    for (const gap of [0.6, 0.7]) {
      expect(await fullestMeterFromOneTap(gap, TAP_TICKS, chest), `gap ${gap} m`).toBeGreaterThan(0);
    }
  });

  it('up close, bodies almost touching, a Punch still lands on the head', async () => {
    for (const gap of [0.45, 0.5]) {
      expect(await fullestMeterFromOneTap(gap, TAP_TICKS, DUMMY_HEAD.y), `gap ${gap} m`).toBeGreaterThan(0);
    }
  });

  it('one Punch never Stuns, but a few in a row do', async () => {
    for (const gap of [0.6, 0.7]) {
      const sim = await puncherFacingDummy(gap);
      tapAt(sim, DUMMY_HEAD);
      expect(stunOf(sim, 'dummy').stunned, `gap ${gap} m: Stunned by one Punch`).toBe(false);

      let punches = 1;
      while (!stunOf(sim, 'dummy').stunned && punches < 8) {
        walkBackToFightingDistance(sim, gap);
        tapAt(sim, partPose(sim, 'dummy', 'head').position);
        punches++;
      }
      // About three to five, loosely.
      expect(stunOf(sim, 'dummy').stunned, `gap ${gap} m: never Stunned`).toBe(true);
      expect(punches, `gap ${gap} m`).toBeGreaterThanOrEqual(2);
      expect(punches, `gap ${gap} m`).toBeLessThanOrEqual(6);
    }
  });
});
