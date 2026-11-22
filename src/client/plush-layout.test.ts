import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CHARACTER_BODY_PLAN, type Vec3 } from '../sim';
import { PALETTES, plushLayout, SPECIES, speciesFor, stunnedColor, type Piece } from './plush-layout';

/**
 * A lower bound on how far `point` (in the part's frame) lies inside a drawn piece: negative
 * when outside. Pieces are unit shapes (or metre-sized capsules) scaled, rotated, then moved.
 */
function depthInside(piece: Piece, point: Vec3): number {
  const [sx, sy, sz] = piece.scale;
  const local = new THREE.Vector3(point.x, point.y, point.z)
    .sub(new THREE.Vector3(...piece.position))
    .applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...piece.rotation)).invert())
    .divide(new THREE.Vector3(sx, sy, sz));
  let unscaledDepth: number;
  switch (piece.shape.kind) {
    case 'sphere':
      unscaledDepth = 1 - local.length();
      break;
    case 'capsule': {
      const half = piece.shape.length / 2;
      const y = Math.min(half, Math.max(-half, local.y));
      unscaledDepth = piece.shape.radius - Math.hypot(local.x, local.y - y, local.z);
      break;
    }
    default:
      return -Infinity;
  }
  // A ball of the unscaled depth around the point, scaled, still holds a ball this big.
  return unscaledDepth * Math.min(sx, sy, sz);
}

/** How deep a joint's anchor must sit inside both parts' drawn bodies, so joint stretch shows no gap (m). */
const JOINT_OVERLAP = 0.03;

/** Points checked along the line from a part's centre to a joint. */
const PATH_SAMPLES = 24;

describe('plush Character look', () => {
  it.each(SPECIES)('%s: every joint is drawn closed, its anchor deep inside both parts it joins, so bending never shows a gap', (species) => {
    const layout = plushLayout(species, CHARACTER_BODY_PLAN);
    for (const { parent, child, anchor } of CHARACTER_BODY_PLAN.joints) {
      for (const part of [parent, child]) {
        const center = CHARACTER_BODY_PLAN.parts[part].center;
        const local = { x: anchor.x - center.x, y: anchor.y - center.y, z: anchor.z - center.z };
        const depthAt = (t: number) => Math.max(...layout[part].body.map((piece) => depthInside(piece, { x: local.x * t, y: local.y * t, z: local.z * t })));
        expect(depthAt(1), `${parent}-${child} joint inside ${part}`).toBeGreaterThanOrEqual(JOINT_OVERLAP);
        // ...and joined to the part's body by solid drawing all the way from its centre, not a ball floating free.
        for (let i = 0; i < PATH_SAMPLES; i++) {
          expect(depthAt(i / PATH_SAMPLES), `${parent}-${child} joint joined to ${part}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('comes in six species, each in its own colours', () => {
    expect([...SPECIES].sort()).toEqual(['bear', 'bunny', 'cat', 'dog', 'fox', 'pig']);
    const bodyColors = new Set(SPECIES.map((species) => PALETTES[species].body));
    expect(bodyColors.size).toBe(6);
    // Each species is drawn in its own palette.
    for (const species of SPECIES) {
      const drawn = Object.values(plushLayout(species, CHARACTER_BODY_PLAN)).flatMap((part) => part.body.map((piece) => piece.color));
      expect(drawn).toContain(PALETTES[species].body);
      expect(drawn).toContain(PALETTES[species].accent);
    }
  });

  it('draws the player as a bear and every other Character as a species picked from its id, kept for good', () => {
    expect(speciesFor('player', 'player')).toBe('bear');
    const ids = Array.from({ length: 24 }, (_, i) => `dummy-${i}`);
    const picked = ids.map((id) => speciesFor(id, 'player'));
    // The same id always gets the same species...
    expect(ids.map((id) => speciesFor(id, 'player'))).toEqual(picked);
    // ...and a crowd of Characters shows every species.
    expect(new Set(picked).size).toBe(6);
  });

  it("washes a Stunned Character's colours toward grey", () => {
    // The fox's orange, 60% of the way to light grey (0xb8b8b8).
    expect(stunnedColor(0xe8743b).toString(16)).toBe('cb9d86');
    // Grey stays grey; black and white come most of the way to it.
    expect(stunnedColor(0xb8b8b8)).toBe(0xb8b8b8);
    expect(stunnedColor(0x000000)).toBe(0x6e6e6e);
    expect(stunnedColor(0xffffff)).toBe(0xd4d4d4);
  });
});
