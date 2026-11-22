import RAPIER from '@dimforge/rapier3d-compat';

export const ANGULAR_AXES = [RAPIER.JointAxis.AngX, RAPIER.JointAxis.AngY, RAPIER.JointAxis.AngZ] as const;
export const LINEAR_AXES = [RAPIER.JointAxis.LinX, RAPIER.JointAxis.LinY, RAPIER.JointAxis.LinZ] as const;

/**
 * Create an impulse joint and return it with per-axis motor methods. rapier3d-compat 0.21
 * returns spherical and generic joints untyped, so those methods are missing; they live on
 * its SphericalImpulseJoint class but drive any joint axis, so the handle is re-wrapped in it.
 */
export function createMotorisedJoint(
  world: RAPIER.World,
  data: RAPIER.JointData,
  body1: RAPIER.RigidBody,
  body2: RAPIER.RigidBody,
): RAPIER.SphericalImpulseJoint {
  const { handle } = world.createImpulseJoint(data, body1, body2, true);
  return new RAPIER.SphericalImpulseJoint(world.impulseJoints.raw, world.bodies, handle);
}

/** Limits (radians) on a joint's rotation about one axis of its frame. */
export interface AngleRange {
  readonly min: number;
  readonly max: number;
}

/**
 * Limit an impulse joint's rotation about each of its angular axes. rapier3d-compat 0.21 only
 * exposes limits on revolute and prismatic joints, but its raw joint set limits any joint axis;
 * spherical joints honour them too. Rapier measures each axis as the matching component of the
 * relative rotation, so ranges must stay within ±180°.
 */
export function limitAngles(
  world: RAPIER.World,
  joint: RAPIER.ImpulseJoint,
  ranges: Readonly<Record<'x' | 'y' | 'z', AngleRange>>,
): void {
  // The raw API takes its own axis enum, numbered like JointAxis.
  const raw = world.impulseJoints.raw as unknown as { jointSetLimits(handle: number, axis: number, min: number, max: number): void };
  const axes = { x: RAPIER.JointAxis.AngX, y: RAPIER.JointAxis.AngY, z: RAPIER.JointAxis.AngZ } as const;
  for (const key of ['x', 'y', 'z'] as const) {
    const { min, max } = ranges[key];
    raw.jointSetLimits(joint.handle, axes[key], min, max);
  }
}
