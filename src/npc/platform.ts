import type { Arena, Vec3 } from '../sim';

/** Half a size along x and z (m), measured from the Arena's centre. */
export interface HalfSize {
  readonly x: number;
  readonly z: number;
}

/**
 * The platform an NPC fights on, as a player sees it: where its edges are, how high its top is,
 * and how high the lip around it rises.
 */
export interface Platform {
  /** Half the platform's size: its edges, measured from the Arena's centre. */
  readonly half: HalfSize;
  /** Height of the platform's top (m). */
  readonly top: number;
  /** Height of the top of the lip around its edge (m). */
  readonly lipTop: number;
  /** The way to the edge nearest a point: a unit vector along x or z. */
  towardNearestEdge(point: Vec3): Vec3;
  /** How far the edge the way `out` points (a unit vector along x or z) is from the Arena's centre (m). */
  edgeAlong(out: Vec3): number;
  /** How far (m) a point is out past the edge the way `out` points; negative inside it. */
  pastTheEdge(point: Vec3, out: Vec3): number;
  /** Whether a point is out past any of the platform's edges, over the drop. */
  outPastTheEdge(point: Vec3): boolean;
}

export function platformOf(arena: Arena): Platform {
  const platform = arena.boxes.find((box) => box.kind === 'platform');
  if (!platform) throw new Error('an NPC needs an Arena with a platform to stand on');
  const top = platform.center.y + platform.halfExtents.y;
  const lip = arena.boxes.find((box) => box.kind === 'lip');
  const half: HalfSize = { x: platform.halfExtents.x, z: platform.halfExtents.z };
  const edgeAlong = (out: Vec3) => (out.x !== 0 ? half.x : half.z);
  return {
    half,
    top,
    lipTop: lip ? lip.center.y + lip.halfExtents.y : top,
    towardNearestEdge(point) {
      const toX = half.x - Math.abs(point.x);
      const toZ = half.z - Math.abs(point.z);
      return toX < toZ ? { x: Math.sign(point.x) || 1, y: 0, z: 0 } : { x: 0, y: 0, z: Math.sign(point.z) || 1 };
    },
    edgeAlong,
    pastTheEdge(point, out) {
      return point.x * out.x + point.z * out.z - edgeAlong(out);
    },
    outPastTheEdge(point) {
      return Math.abs(point.x) > half.x || Math.abs(point.z) > half.z;
    },
  };
}
