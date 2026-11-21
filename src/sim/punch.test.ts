import { describe, expect, it } from 'vitest';
import type { Simulation, Vec3 } from './index';
import { facingPair, handState, holding, ONE_SECOND, stepFor, stunOf } from './test-support';

/** Fighting distance: close enough for a Punch to land squarely. */
const GAP = 0.7;
const DUMMY_HEAD: Vec3 = { x: 0, y: 2.0, z: GAP };
/** A quick press and release, as a player taps a mouse button: well inside the tap time. */
const TAP_TICKS = 5;

/** A puncher at the Arena's centre facing +z, with a Dummy standing just in front of it. */
function puncherFacingDummy() {
  return facingPair('puncher', 'dummy', GAP);
}

/** Tap the puncher's right Hand at the Aim point, then let the Punch play out; calls onTick after every tick. */
function tapAt(sim: Simulation, aimPoint: Vec3, onTick: () => void = () => {}): void {
  for (let i = 0; i < TAP_TICKS; i++) {
    sim.step({ puncher: holding(aimPoint, ['right']) });
    onTick();
  }
  for (let i = 0; i < ONE_SECOND / 2; i++) {
    sim.step({ puncher: holding(aimPoint, []) });
    onTick();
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
