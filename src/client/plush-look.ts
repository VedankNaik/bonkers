import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BodyPartName, BodyPlan } from '../sim';
import { plushLayout, stunnedColor, type PartLayout, type Piece, type Species } from './plush-layout';

/**
 * Builds the toon plush look (plush-layout.ts) into meshes: cel-shaded (a 3-step toon gradient)
 * with dark inverted-hull outlines.
 *
 * Cheap to draw many of: each body part's pieces are merged into one vertex-coloured mesh and
 * one outline mesh (plus the head's eyes), so a Character is about two draws per part. Geometry
 * is built once per species and shared by every Character of that species, and all Characters
 * share the same three materials. A Stunned Character swaps to geometry coloured washed-out grey.
 */

/** One Character's drawn body: a group per body part, to be posed like that part's physics body. */
export interface CharacterLook {
  readonly parts: ReadonlyMap<BodyPartName, THREE.Object3D>;
  /** Draw it Stunned (X eyes, greyed colours) or not. */
  setStunned(stunned: boolean): void;
}

export interface PlushLooks {
  /** A new Character drawn as a species; add its parts to the scene. */
  create(species: Species): CharacterLook;
}

const OUTLINE_COLOR = 0x2a1f2e;
/** How far the outline stands out from the surface (m). */
const OUTLINE_THICKNESS = 0.016;

// Segment counts kept low: a Character is ~45 pieces, drawn twice (and again for shadows).
const UNIT_SPHERE = new THREE.SphereGeometry(1, 20, 14);
/** For small details (eyes, noses, tails), which never show their facets. */
const SMALL_SPHERE = new THREE.SphereGeometry(1, 10, 7);
/** Pieces no bigger than this (m) count as small details. */
const SMALL_PIECE = 0.06;
const UNIT_CONE = new THREE.ConeGeometry(1, 1, 14);
const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 14);
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

function baseGeometry({ shape, scale }: Piece): THREE.BufferGeometry {
  switch (shape.kind) {
    case 'sphere':
      return Math.max(...scale) <= SMALL_PIECE ? SMALL_SPHERE : UNIT_SPHERE;
    case 'cone':
      return UNIT_CONE;
    case 'cylinder':
      return UNIT_CYLINDER;
    case 'box':
      return UNIT_BOX;
    case 'capsule':
      return new THREE.CapsuleGeometry(shape.radius, shape.length, 5, 14);
  }
}

/**
 * Pieces baked into one geometry in their part's frame (metres), each vertex in its piece's
 * colour; or undefined if there are none. Baking the scale in keeps outline thickness the
 * same in metres on every piece.
 */
function merge(pieces: readonly Piece[], colorOf: (color: number) => number, withColor: boolean): THREE.BufferGeometry | undefined {
  if (pieces.length === 0) return undefined;
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const baked = pieces.map((piece) => {
    const g = piece.shape.kind === 'capsule' ? baseGeometry(piece) : baseGeometry(piece).clone();
    g.deleteAttribute('uv');
    matrix.compose(
      new THREE.Vector3(...piece.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...piece.rotation)),
      new THREE.Vector3(...piece.scale),
    );
    g.applyMatrix4(matrix);
    if (withColor) {
      // Colours are sRGB; vertex colours are in the linear working space.
      color.setHex(colorOf(piece.color));
      const count = g.getAttribute('position').count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    return g;
  });
  const merged = mergeGeometries(baked);
  for (const g of baked) g.dispose();
  if (!merged) throw new Error('plush pieces could not be merged');
  return merged;
}

const sameColor = (color: number) => color;

/** One part's shared geometry, for drawing it Stunned or not. */
interface PartGeometry {
  readonly body: THREE.BufferGeometry | undefined;
  readonly bodyStunned: THREE.BufferGeometry | undefined;
  readonly outline: THREE.BufferGeometry | undefined;
  readonly whileNotStunned: THREE.BufferGeometry | undefined;
  readonly whileStunned: THREE.BufferGeometry | undefined;
}

function toonGradient(): THREE.DataTexture {
  const shades = [90, 180, 255];
  const texture = new THREE.DataTexture(new Uint8Array(shades.flatMap((v) => [v, v, v, 255])), shades.length, 1);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Back faces pushed out along their normals, drawn flat dark behind the surface. */
function outlineMaterial(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `vec3 transformed = position + normal * ${OUTLINE_THICKNESS.toFixed(4)};`,
    );
  };
  material.customProgramCacheKey = () => 'plush-outline';
  return material;
}

export function createPlushLooks(plan: BodyPlan): PlushLooks {
  const surface = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  const outline = outlineMaterial();
  const geometryBySpecies = new Map<Species, ReadonlyMap<BodyPartName, PartGeometry>>();

  const geometryFor = (species: Species): ReadonlyMap<BodyPartName, PartGeometry> => {
    let found = geometryBySpecies.get(species);
    if (!found) {
      const parts = new Map<BodyPartName, PartGeometry>();
      for (const [part, layout] of Object.entries(plushLayout(species, plan)) as [BodyPartName, PartLayout][]) {
        parts.set(part, {
          body: merge(layout.body, sameColor, true),
          bodyStunned: merge(layout.body, stunnedColor, true),
          outline: merge(layout.body.filter((piece) => piece.outlined), sameColor, false),
          whileNotStunned: merge(layout.whileNotStunned, sameColor, true),
          whileStunned: merge(layout.whileStunned, sameColor, true),
        });
      }
      found = parts;
      geometryBySpecies.set(species, found);
    }
    return found;
  };

  return {
    create(species) {
      const parts = new Map<BodyPartName, THREE.Object3D>();
      const stunSwaps: (readonly [THREE.Mesh, THREE.BufferGeometry, THREE.BufferGeometry])[] = [];
      const notStunnedMeshes: THREE.Mesh[] = [];
      const stunnedMeshes: THREE.Mesh[] = [];
      for (const [part, geometry] of geometryFor(species)) {
        const group = new THREE.Group();
        if (geometry.body && geometry.bodyStunned) {
          const body = new THREE.Mesh(geometry.body, surface);
          body.castShadow = true;
          group.add(body);
          stunSwaps.push([body, geometry.body, geometry.bodyStunned]);
        }
        if (geometry.outline) group.add(new THREE.Mesh(geometry.outline, outline));
        if (geometry.whileNotStunned) {
          const mesh = new THREE.Mesh(geometry.whileNotStunned, surface);
          group.add(mesh);
          notStunnedMeshes.push(mesh);
        }
        if (geometry.whileStunned) {
          const mesh = new THREE.Mesh(geometry.whileStunned, surface);
          mesh.visible = false;
          group.add(mesh);
          stunnedMeshes.push(mesh);
        }
        parts.set(part, group);
      }

      let stunnedNow = false;
      return {
        parts,
        setStunned(stunned) {
          if (stunned === stunnedNow) return;
          stunnedNow = stunned;
          for (const [mesh, normal, greyed] of stunSwaps) mesh.geometry = stunned ? greyed : normal;
          for (const mesh of notStunnedMeshes) mesh.visible = !stunned;
          for (const mesh of stunnedMeshes) mesh.visible = stunned;
        },
      };
    },
  };
}
