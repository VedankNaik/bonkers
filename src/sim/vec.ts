import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from './types';

// Small vector helpers shared inside the sim.

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/** v, shortened to at most `max` long. */
export function clampLength(v: Vec3, max: number): Vec3 {
  const l = length(v);
  return l > max ? scale(v, max / l) : v;
}

export function isFiniteVec(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

/** Rotate v by unit quaternion q, or by its inverse. */
function rotate(q: RAPIER.Rotation, v: Vec3, inverse = false): Vec3 {
  const s = inverse ? -1 : 1;
  const qx = q.x * s;
  const qy = q.y * s;
  const qz = q.z * s;
  // v + 2w(q × v) + 2q × (q × v)
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);
  return {
    x: v.x + q.w * tx + (qy * tz - qz * ty),
    y: v.y + q.w * ty + (qz * tx - qx * tz),
    z: v.z + q.w * tz + (qx * ty - qy * tx),
  };
}

/** A point given in a body's local frame, in world space. */
export function worldPoint(body: RAPIER.RigidBody, local: Vec3): Vec3 {
  return add(body.translation(), rotate(body.rotation(), local));
}

/** A world-space point, in a body's local frame. */
export function localPoint(body: RAPIER.RigidBody, world: Vec3): Vec3 {
  return rotate(body.rotation(), sub(world, body.translation()), true);
}
