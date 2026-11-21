import type { Arena, ArenaBox, Vec3 } from './types';

const PLATFORM_HALF_SIZE = 10;
const PLATFORM_THICKNESS = 1;
const LIP_HEIGHT = 0.3;
const LIP_WIDTH = 0.4;
const KILL_HEIGHT = -15;
/** How far inside the lip a respawn point must be, so a Character doesn't respawn half on it. */
const RESPAWN_CLEARANCE = 0.5;
const ARENA_CENTER: Vec3 = { x: 0, y: 0, z: 0 };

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

/**
 * Where a Character starting at `start` respawns: that point on the platform top if it
 * is well inside the lip, otherwise the Arena's centre.
 */
export function respawnPoint(start: Vec3): Vec3 {
  const reach = PLATFORM_HALF_SIZE - LIP_WIDTH - RESPAWN_CLEARANCE;
  const onArena = Math.abs(start.x) <= reach && Math.abs(start.z) <= reach;
  return onArena ? { x: start.x, y: 0, z: start.z } : ARENA_CENTER;
}
