import { describe, expect, it } from 'vitest';
import { createSimulation, type BodyPartName, type Simulation, type Tuning, type Vec3 } from './index';
import { ballsToStun, holding, ONE_SECOND, partPose, stepFor, stunOf } from './test-support';

/** Rotate a local point by a body's pose into world space. */
function worldPoint(sim: Simulation, id: string, part: BodyPartName, local: Vec3): Vec3 {
  const { position: p, rotation: q } = partPose(sim, id, part);
  const cx = q.y * local.z - q.z * local.y;
  const cy = q.z * local.x - q.x * local.z;
  const cz = q.x * local.y - q.y * local.x;
  return {
    x: p.x + local.x + 2 * (q.w * cx + (q.y * cz - q.z * cy)),
    y: p.y + local.y + 2 * (q.w * cy + (q.z * cx - q.x * cz)),
    z: p.z + local.z + 2 * (q.w * cz + (q.x * cy - q.y * cx)),
  };
}

/**
 * Joints as built in the standing pose (character.ts): where each joint sits on its parent and on
 * its child, relative to each part's centre. A joint holding together keeps the two together.
 */
const JOINTS: readonly (readonly [BodyPartName, Vec3, BodyPartName, Vec3])[] = [
  ['torso', { x: 0, y: 0.44, z: 0 }, 'head', { x: 0, y: -0.18, z: 0 }],
  ['pelvis', { x: 0, y: 0.22, z: 0 }, 'torso', { x: 0, y: -0.3, z: 0 }],
  ['torso', { x: 0.34, y: 0.28, z: 0 }, 'leftUpperArm', { x: 0, y: 0.22, z: 0 }],
  ['torso', { x: -0.34, y: 0.28, z: 0 }, 'rightUpperArm', { x: 0, y: 0.22, z: 0 }],
  ['leftUpperArm', { x: 0, y: -0.22, z: 0 }, 'leftForearm', { x: 0, y: 0.22, z: 0 }],
  ['rightUpperArm', { x: 0, y: -0.22, z: 0 }, 'rightForearm', { x: 0, y: 0.22, z: 0 }],
];

function widestJointGap(sim: Simulation, id: string): number {
  let widest = 0;
  for (const [parent, onParent, child, onChild] of JOINTS) {
    const a = worldPoint(sim, id, parent, onParent);
    const b = worldPoint(sim, id, child, onChild);
    widest = Math.max(widest, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
  }
  return widest;
}

/**
 * A grabber lifting a Stunned Dummy off the floor with both Hands and swinging it about, as a
 * player winding up a throw: the widest any joint of either Character comes apart.
 */
async function widestGapWhileCarrying(tuning: Partial<Tuning>): Promise<number> {
  const sim = await createSimulation({ tuning: { stunDuration: 8, ...tuning }, testBodies: ballsToStun({ x: 0, y: 0, z: 1 }) });
  sim.addCharacter({ id: 'grabber', position: { x: 0, y: 0, z: 0 } });
  sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 1 } });
  for (let i = 0; i < 3 * ONE_SECOND && !stunOf(sim, 'dummy').stunned; i++) sim.step({});
  stepFor(sim, ONE_SECOND);
  let widest = 0;
  for (let i = 0; i < 4 * ONE_SECOND; i++) {
    const at = partPose(sim, 'grabber', 'torso').position;
    const lifting = i < 1.5 * ONE_SECOND;
    // Hands at the lying Dummy's torso, then up overhead, then swung round to one side and back.
    const target = lifting ? partPose(sim, 'dummy', 'torso').position : { x: at.x + Math.sin(i / 10) * 1.2, y: 2.2, z: at.z + 0.6 };
    sim.step({ grabber: { ...holding(target, ['left', 'right']), faceAimPoint: lifting } });
    widest = Math.max(widest, widestJointGap(sim, 'grabber'), widestJointGap(sim, 'dummy'));
  }
  return widest;
}

describe('joints under load', () => {
  it('standing still, every joint holds together', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 0 } });
    stepFor(sim, ONE_SECOND);
    expect(widestJointGap(sim, 'dummy')).toBeLessThan(0.005);
  });

  it('carrying and swinging a limp Character, no joint of either comes visibly apart', async () => {
    expect(await widestGapWhileCarrying({})).toBeLessThan(0.03);
  });
});
