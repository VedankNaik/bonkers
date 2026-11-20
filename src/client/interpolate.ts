import type { BodyPose, Quat, Vec3 } from '../sim';

export interface InterpolatedPose {
  readonly position: Vec3;
  readonly rotation: Quat;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function nlerpQuat(a: Quat, b: Quat, t: number): Quat {
  // Take the short way round, then normalise; plenty for one 1/60 s step.
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const x = lerp(a.x, sign * b.x, t);
  const y = lerp(a.y, sign * b.y, t);
  const z = lerp(a.z, sign * b.z, t);
  const w = lerp(a.w, sign * b.w, t);
  const len = Math.hypot(x, y, z, w) || 1;
  return { x: x / len, y: y / len, z: z / len, w: w / len };
}

/** Pose between the previous and current tick; uses the current pose for bodies new this tick. */
export function interpolatePose(previous: BodyPose | undefined, current: BodyPose, alpha: number): InterpolatedPose {
  if (!previous) return current;
  const p = previous.position;
  const c = current.position;
  return {
    position: { x: lerp(p.x, c.x, alpha), y: lerp(p.y, c.y, alpha), z: lerp(p.z, c.z, alpha) },
    rotation: nlerpQuat(previous.rotation, current.rotation, alpha),
  };
}
