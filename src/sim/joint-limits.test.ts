import { describe, expect, it } from 'vitest';
import { createSimulation, type BodyPartName, type Quat, type Simulation, type TestBodySpec, type Vec3 } from './index';
import { ONE_SECOND, partPose } from './test-support';

/** Rotate v by the inverse of unit quaternion q (world → that body's local frame). */
function intoFrame(q: Quat, v: Vec3): Vec3 {
  // Inverse of a unit quaternion is its conjugate.
  const x = -q.x;
  const y = -q.y;
  const z = -q.z;
  const w = q.w;
  // v' = v + 2w(u × v) + 2u × (u × v), u = (x, y, z)
  const cx = y * v.z - z * v.y;
  const cy = z * v.x - x * v.z;
  const cz = x * v.y - y * v.x;
  return {
    x: v.x + 2 * (w * cx + (y * cz - z * cy)),
    y: v.y + 2 * (w * cy + (z * cx - x * cz)),
    z: v.z + 2 * (w * cz + (x * cy - y * cx)),
  };
}

/** A body's local -y axis (down its length, away from the joint it hangs from) in world space. */
function downAxis(q: Quat): Vec3 {
  return { x: -2 * (q.x * q.y - q.w * q.z), y: -(1 - 2 * (q.x * q.x + q.z * q.z)), z: -2 * (q.y * q.z + q.w * q.x) };
}

/**
 * Where a child part points, seen from its parent: the child's down axis in the parent's frame.
 * Characters are built facing +z with their left at +x, every part's down axis along -y; so in
 * the standing pose this is (0, -1, 0), and a forward bend gives it a +z component.
 */
function childDirection(sim: Simulation, id: string, parent: BodyPartName, child: BodyPartName): Vec3 {
  return intoFrame(partPose(sim, id, parent).rotation, downAxis(partPose(sim, id, child).rotation));
}

const deg = (d: number) => (d * Math.PI) / 180;

interface Bends {
  /** Most an elbow bent backwards (a forearm pointing behind its upper arm), as a sine. */
  elbowBackward: number;
  /** Most an elbow bent sideways, as a sine. */
  elbowSideways: number;
}

/** Step the sim, tracking how far either elbow of `id` bends the wrong way. */
function worstElbowsOver(sim: Simulation, id: string, ticks: number): Bends {
  const worst: Bends = { elbowBackward: -1, elbowSideways: 0 };
  for (let i = 0; i < ticks; i++) {
    sim.step({});
    for (const [upper, fore] of [
      ['leftUpperArm', 'leftForearm'],
      ['rightUpperArm', 'rightForearm'],
    ] as const) {
      const d = childDirection(sim, id, upper, fore);
      worst.elbowBackward = Math.max(worst.elbowBackward, -d.z);
      worst.elbowSideways = Math.max(worst.elbowSideways, Math.abs(d.x));
    }
  }
  return worst;
}

/**
 * Balls about as heavy as a forearm, thrown hard (10 m/s) from in front at both forearms of a
 * Character standing at the centre.
 */
const BALLS_AT_FOREARMS: TestBodySpec[] = [0.34, -0.34].map((x, i) => ({
  id: `ball${i}`,
  radius: 0.12,
  position: { x, y: 0.95, z: 1.2 },
  velocity: { x: 0, y: 0, z: -10 },
}));

describe('joint limits', () => {
  it('hit hard from in front, elbows never bend backwards or sideways', async () => {
    const sim = await createSimulation({ testBodies: BALLS_AT_FOREARMS });
    sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 0 } });

    const worst = worstElbowsOver(sim, 'dummy', ONE_SECOND);

    expect(worst.elbowBackward).toBeLessThan(Math.sin(deg(15)));
    expect(worst.elbowSideways).toBeLessThan(Math.sin(deg(25)));
  });
});
