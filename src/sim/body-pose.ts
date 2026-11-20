import type RAPIER from '@dimforge/rapier3d-compat';
import type { BodyPose, BodyShape } from './types';

/** Copy a rigid body's current pose out of Rapier into plain snapshot data. */
export function bodyPose(id: string, shape: BodyShape, body: RAPIER.RigidBody): BodyPose {
  const t = body.translation();
  const r = body.rotation();
  return {
    id,
    shape,
    position: { x: t.x, y: t.y, z: t.z },
    rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
  };
}
