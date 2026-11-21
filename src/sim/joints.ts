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
