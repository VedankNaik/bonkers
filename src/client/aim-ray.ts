import type { Arena, ArenaBox, BodyPose, Vec3 } from '../sim';

/**
 * Where the cursor ray meets the world, for the Arena camera's Aim point. Pure geometry
 * over the Arena's boxes and the bodies drawn from the latest snapshot.
 */

/** A ray from `origin` along the unit vector `direction`. */
export interface Ray {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

/** What the cursor ray can land on: the Arena, and bodies (other Characters') in the latest snapshot. */
export interface AimWorld {
  readonly arena: Arena;
  readonly bodies: readonly BodyPose[];
}

/** The point `distance` along the ray (behind its origin if negative). */
export function pointAlong(ray: Ray, distance: number): Vec3 {
  const { origin: o, direction: d } = ray;
  return { x: o.x + d.x * distance, y: o.y + d.y * distance, z: o.z + d.z * distance };
}

/** Below this, a direction component counts as zero: the ray runs parallel to that axis or plane. */
const PARALLEL_EPSILON = 1e-12;

/** The smallest of some distances along a ray, ignoring misses (undefined). */
function nearest(distances: Iterable<number | undefined>): number | undefined {
  let best: number | undefined;
  for (const distance of distances) if (distance !== undefined && (best === undefined || distance < best)) best = distance;
  return best;
}

/** Distance along the ray to where it enters an axis-aligned box, or undefined if it misses (slab method). */
function hitBox(ray: Ray, box: ArenaBox): number | undefined {
  let near = 0;
  let far = Infinity;
  for (const axis of ['x', 'y', 'z'] as const) {
    const origin = ray.origin[axis];
    const direction = ray.direction[axis];
    const min = box.center[axis] - box.halfExtents[axis];
    const max = box.center[axis] + box.halfExtents[axis];
    if (Math.abs(direction) < PARALLEL_EPSILON) {
      if (origin < min || origin > max) return undefined;
      continue;
    }
    const a = (min - origin) / direction;
    const b = (max - origin) / direction;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return undefined;
  }
  return near;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Distance along the ray to where it enters a sphere, or undefined if it misses. */
function hitSphere(ray: Ray, centre: Vec3, radius: number): number | undefined {
  const toOrigin = sub(ray.origin, centre);
  const b = dot(toOrigin, ray.direction);
  const c = dot(toOrigin, toOrigin) - radius * radius;
  const discriminant = b * b - c;
  if (discriminant < 0) return undefined;
  const distance = -b - Math.sqrt(discriminant);
  return distance >= 0 ? distance : undefined;
}

/** A body's local y axis in world space: a capsule's axis. */
function localUp(body: BodyPose): Vec3 {
  const { x, y, z, w } = body.rotation;
  return { x: 2 * (x * y - w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) };
}

/** Distance along the ray to where it enters a capsule (a cylinder capped by two spheres), or undefined if it misses. */
function hitCapsule(ray: Ray, body: BodyPose, radius: number, halfHeight: number): number | undefined {
  const axis = localUp(body);
  // The cylinder: solve for points one radius from the axis, within the half height.
  let cylinder: number | undefined;
  const toOrigin = sub(ray.origin, body.position);
  const dAlong = dot(ray.direction, axis);
  const oAlong = dot(toOrigin, axis);
  const dPerp = sub(ray.direction, { x: axis.x * dAlong, y: axis.y * dAlong, z: axis.z * dAlong });
  const oPerp = sub(toOrigin, { x: axis.x * oAlong, y: axis.y * oAlong, z: axis.z * oAlong });
  const a = dot(dPerp, dPerp);
  if (a > PARALLEL_EPSILON) {
    const b = dot(oPerp, dPerp);
    const c = dot(oPerp, oPerp) - radius * radius;
    const discriminant = b * b - a * c;
    if (discriminant >= 0) {
      const distance = (-b - Math.sqrt(discriminant)) / a;
      if (distance >= 0 && Math.abs(oAlong + dAlong * distance) <= halfHeight) cylinder = distance;
    }
  }
  // The end caps.
  const cap = (end: number) =>
    hitSphere(ray, { x: body.position.x + axis.x * end, y: body.position.y + axis.y * end, z: body.position.z + axis.z * end }, radius);
  return nearest([cylinder, cap(halfHeight), cap(-halfHeight)]);
}

/** Height of the platform's top surface (m). */
function arenaTop(arena: Arena): number {
  const platform = arena.boxes.find((box) => box.kind === 'platform');
  return platform ? platform.center.y + platform.halfExtents.y : 0;
}

function hitBody(ray: Ray, body: BodyPose): number | undefined {
  const { shape } = body;
  return shape.kind === 'sphere' ? hitSphere(ray, body.position, shape.radius) : hitCapsule(ray, body, shape.radius, shape.halfHeight);
}

/** How far along the ray it aims when it hits nothing at all, pointing at the sky (m). */
const SKY_AIM_DISTANCE = 30;

/**
 * The first point the ray hits in the world. Missing everything, it aims where the ray
 * crosses the Arena top's level (out over the void), or, pointing at the sky, far along it.
 */
export function aimPointUnder(ray: Ray, world: AimWorld): Vec3 {
  const hit = nearest([...world.arena.boxes.map((box) => hitBox(ray, box)), ...world.bodies.map((body) => hitBody(ray, body))]);
  if (hit !== undefined) return pointAlong(ray, hit);
  const toArenaTop = ray.direction.y < -PARALLEL_EPSILON ? (arenaTop(world.arena) - ray.origin.y) / ray.direction.y : -1;
  return pointAlong(ray, toArenaTop >= 0 ? toArenaTop : SKY_AIM_DISTANCE);
}
