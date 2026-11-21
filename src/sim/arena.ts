import type { Arena, ArenaBox, Vec3 } from './types';

const PLATFORM_HALF_SIZE = 10;
const PLATFORM_THICKNESS = 1;
const LIP_HEIGHT = 0.3;
const LIP_WIDTH = 0.4;
const KILL_HEIGHT = -15;
/** How far inside the lip a respawn point must be, so a Character doesn't respawn half on it. */
const RESPAWN_CLEARANCE = 0.5;
const ARENA_CENTER: Vec3 = { x: 0, y: 0, z: 0 };
/** Horizontal gap a respawning Character keeps from every Character already on the Arena. */
const RESPAWN_SPACING = 1.2;
/** Directions tried on each ring when searching outward for a clear respawn spot. */
const RESPAWN_SEARCH_DIRECTIONS = 8;
/** Furthest inside the platform edge a respawn point may be. */
const RESPAWN_REACH = PLATFORM_HALF_SIZE - LIP_WIDTH - RESPAWN_CLEARANCE;

/** One flat square platform, top at y = 0, with a raised lip around its edge. */
export function buildArena(): Arena {
  const s = PLATFORM_HALF_SIZE;
  const lipHalfWidth = LIP_WIDTH / 2;
  const lipY = LIP_HEIGHT / 2;
  const lipInset = s - lipHalfWidth;

  const platform: ArenaBox = {
    kind: 'platform',
    center: { x: 0, y: -PLATFORM_THICKNESS / 2, z: 0 },
    halfExtents: { x: s, y: PLATFORM_THICKNESS / 2, z: s },
  };

  // North/south lips span the full width; east/west lips fit between them.
  const lips: ArenaBox[] = [
    { center: { x: 0, y: lipY, z: lipInset }, halfExtents: { x: s, y: lipY, z: lipHalfWidth } },
    { center: { x: 0, y: lipY, z: -lipInset }, halfExtents: { x: s, y: lipY, z: lipHalfWidth } },
    { center: { x: lipInset, y: lipY, z: 0 }, halfExtents: { x: lipHalfWidth, y: lipY, z: s - LIP_WIDTH } },
    { center: { x: -lipInset, y: lipY, z: 0 }, halfExtents: { x: lipHalfWidth, y: lipY, z: s - LIP_WIDTH } },
  ].map((box) => ({ kind: 'lip', ...box }));

  return { boxes: [platform, ...lips], killHeight: KILL_HEIGHT };
}

function withinReach(point: Vec3): boolean {
  return Math.abs(point.x) <= RESPAWN_REACH && Math.abs(point.z) <= RESPAWN_REACH;
}

/**
 * Where a Character starting at `start` respawns: that point on the platform top if it
 * is well inside the lip, otherwise the Arena's centre.
 */
export function respawnPoint(start: Vec3): Vec3 {
  return withinReach(start) ? { x: start.x, y: 0, z: start.z } : ARENA_CENTER;
}

/**
 * The respawn spot nearest `preferred` that is at least RESPAWN_SPACING (horizontally) from
 * every occupied point, searching outward in rings. Falls back to `preferred` if the
 * whole Arena is crowded.
 */
export function clearRespawnSpot(preferred: Vec3, occupied: readonly Vec3[]): Vec3 {
  const isClear = (p: Vec3) => occupied.every((o) => Math.hypot(o.x - p.x, o.z - p.z) >= RESPAWN_SPACING);
  if (isClear(preferred)) return preferred;
  const maxRings = Math.ceil((2 * RESPAWN_REACH) / RESPAWN_SPACING);
  for (let ring = 1; ring <= maxRings; ring++) {
    const radius = ring * RESPAWN_SPACING;
    for (let i = 0; i < RESPAWN_SEARCH_DIRECTIONS; i++) {
      const angle = (2 * Math.PI * i) / RESPAWN_SEARCH_DIRECTIONS;
      const candidate = { x: preferred.x + radius * Math.sin(angle), y: preferred.y, z: preferred.z + radius * Math.cos(angle) };
      if (withinReach(candidate) && isClear(candidate)) return candidate;
    }
  }
  return preferred;
}
