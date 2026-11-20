import type { Arena, ArenaBox } from './types';

const PLATFORM_HALF_SIZE = 10;
const PLATFORM_THICKNESS = 1;
const LIP_HEIGHT = 0.3;
const LIP_WIDTH = 0.4;
const KILL_HEIGHT = -15;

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
