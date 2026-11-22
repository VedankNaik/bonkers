import type { BodyPartName, BodyShape, Vec3 } from './types';

/**
 * How a Character's body is laid out (ADR 0001): its rigid body parts and the joints between
 * them, in the standing pose it is built in. Read-only and static, so a renderer can draw over
 * the parts (e.g. place drawn joints at the joint anchors) without reaching into the physics.
 *
 * Built facing +z, so its left side is +x. Every position is in the standing pose, relative to
 * the ground point between the feet, with every part unrotated (capsules run along y).
 */
export interface BodyPlan {
  readonly parts: Readonly<Record<BodyPartName, BodyPartPlan>>;
  /** One per part but the pelvis: each joins a part (child) to the part it hangs from (parent). */
  readonly joints: readonly JointPlan[];
}

export interface BodyPartPlan {
  readonly shape: BodyShape;
  readonly center: Vec3;
}

export interface JointPlan {
  readonly parent: BodyPartName;
  readonly child: BodyPartName;
  /** The point both parts turn about. */
  readonly anchor: Vec3;
}

const ARM_X = 0.34;
const LEG_X = 0.13;

export const CHARACTER_BODY_PLAN: BodyPlan = {
  parts: {
    pelvis: { shape: { kind: 'capsule', radius: 0.17, halfHeight: 0.05 }, center: { x: 0, y: 0.86, z: 0 } },
    torso: { shape: { kind: 'capsule', radius: 0.2, halfHeight: 0.2 }, center: { x: 0, y: 1.38, z: 0 } },
    head: { shape: { kind: 'sphere', radius: 0.17 }, center: { x: 0, y: 2.0, z: 0 } },
    leftUpperArm: { shape: { kind: 'capsule', radius: 0.08, halfHeight: 0.14 }, center: { x: ARM_X, y: 1.44, z: 0 } },
    leftForearm: { shape: { kind: 'capsule', radius: 0.07, halfHeight: 0.15 }, center: { x: ARM_X, y: 1.0, z: 0 } },
    rightUpperArm: { shape: { kind: 'capsule', radius: 0.08, halfHeight: 0.14 }, center: { x: -ARM_X, y: 1.44, z: 0 } },
    rightForearm: { shape: { kind: 'capsule', radius: 0.07, halfHeight: 0.15 }, center: { x: -ARM_X, y: 1.0, z: 0 } },
    leftLeg: { shape: { kind: 'capsule', radius: 0.1, halfHeight: 0.32 }, center: { x: LEG_X, y: 0.42, z: 0 } },
    rightLeg: { shape: { kind: 'capsule', radius: 0.1, halfHeight: 0.32 }, center: { x: -LEG_X, y: 0.42, z: 0 } },
  },
  joints: [
    { parent: 'pelvis', child: 'torso', anchor: { x: 0, y: 1.08, z: 0 } },
    { parent: 'torso', child: 'head', anchor: { x: 0, y: 1.82, z: 0 } },
    { parent: 'torso', child: 'leftUpperArm', anchor: { x: ARM_X, y: 1.66, z: 0 } },
    { parent: 'leftUpperArm', child: 'leftForearm', anchor: { x: ARM_X, y: 1.22, z: 0 } },
    { parent: 'torso', child: 'rightUpperArm', anchor: { x: -ARM_X, y: 1.66, z: 0 } },
    { parent: 'rightUpperArm', child: 'rightForearm', anchor: { x: -ARM_X, y: 1.22, z: 0 } },
    { parent: 'pelvis', child: 'leftLeg', anchor: { x: LEG_X, y: 0.74, z: 0 } },
    { parent: 'pelvis', child: 'rightLeg', anchor: { x: -LEG_X, y: 0.74, z: 0 } },
  ],
};
