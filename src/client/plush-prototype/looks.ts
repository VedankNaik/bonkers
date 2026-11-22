/**
 * PROTOTYPE (branch prototype/plush-characters, never merged to main).
 *
 * Question: what should Characters look like instead of bare capsules, and what does fur cost?
 * Four looks for the same 9 physics bodies, switchable with ?variant= (see switcher.ts):
 *   toon     - A: cel-shaded plush animals with outlines
 *   velvet   - B: soft plush animals, fabric sheen + fuzz bump texture (cheap fake fur)
 *   fur      - C: real shell fur (10 extruded layers per furry mesh) - the expensive one
 *   capsules - D: today's capsules, as the FPS / draw-call baseline
 * Species (?animal=) are drawn the same way in every look; "mixed" picks one per Character.
 *
 * Throwaway: no tests, magic numbers everywhere, geometry hand-placed against character.ts.
 */
import * as THREE from 'three';
import type { BodyPartName, BodyShape, CharacterId } from '../../sim';

export const VARIANTS = ['toon', 'velvet', 'fur', 'capsules'] as const;
export type Variant = (typeof VARIANTS)[number];
export const VARIANT_LABELS: Readonly<Record<Variant, string>> = {
  toon: 'A · Toon plush (cel-shaded, outlined)',
  velvet: 'B · Velvet plush (sheen + fuzz, fake fur)',
  fur: 'C · Shell fur (10 layers, real fur)',
  capsules: 'D · Current capsules (baseline)',
};

export const SPECIES = ['bear', 'cat', 'bunny', 'dog', 'pig', 'fox'] as const;
export type Species = (typeof SPECIES)[number];
export type AnimalChoice = Species | 'mixed';

interface Palette {
  readonly body: number;
  /** Belly, muzzle, paws, inner ears. */
  readonly accent: number;
  /** Ear tips / floppy ears / spots. */
  readonly trim: number;
  readonly nose: number;
}

const PALETTES: Readonly<Record<Species, Palette>> = {
  bear: { body: 0x9a6a48, accent: 0xe2c19c, trim: 0x7a5236, nose: 0x2b1d16 },
  cat: { body: 0x9aa3ad, accent: 0xf2f0ec, trim: 0x6d7680, nose: 0xe88a9a },
  bunny: { body: 0xf3ecea, accent: 0xf6c3cf, trim: 0xe8d9d6, nose: 0xe57f95 },
  dog: { body: 0xe2b57e, accent: 0xfaf1e2, trim: 0x8a5a33, nose: 0x2b1d16 },
  pig: { body: 0xf4b2c0, accent: 0xf8cdd6, trim: 0xe58ea3, nose: 0xc96a80 },
  fox: { body: 0xe8743b, accent: 0xfbf3ea, trim: 0x3a2a24, nose: 0x2b1d16 },
};

const STUN_GREY = new THREE.Color(0xb8b8b8);
const EYE = 0x1d1b22;
const WHITE = 0xffffff;
const OUTLINE = 0x2a1f2e;

export function speciesFor(choice: AnimalChoice, id: CharacterId): Species {
  if (choice !== 'mixed') return choice;
  if (id === 'player') return 'bear';
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPECIES[h % SPECIES.length] ?? 'bear';
}

// ---------- shared geometry and textures ----------

const SPHERE = new THREE.SphereGeometry(1, 32, 20);
const CONE = new THREE.ConeGeometry(1, 1, 20);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 20);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const capsules = new Map<string, THREE.CapsuleGeometry>();
function capsule(radius: number, length: number): THREE.CapsuleGeometry {
  const key = `${radius}:${length}`;
  let g = capsules.get(key);
  if (!g) {
    g = new THREE.CapsuleGeometry(radius, length, 8, 20);
    capsules.set(key, g);
  }
  return g;
}

function noiseTexture(size: number, repeat: number, nearest: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = Math.floor(Math.random() * 256);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  if (nearest) tex.magFilter = tex.minFilter = THREE.NearestFilter;
  return tex;
}

const FUZZ = noiseTexture(128, 6, false);
const STRANDS = noiseTexture(64, 10, true);

const TOON_GRADIENT = (() => {
  const data = new Uint8Array([90, 90, 90, 255, 180, 180, 180, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
})();

/**
 * Unit meshes (spheres, cones scaled into shape) and metre-sized capsules need different
 * extrusion distances for the same outline / fur length.
 */
const isMetric = (g: THREE.BufferGeometry) => g instanceof THREE.CapsuleGeometry;

function outlineMaterial(thickness: number): THREE.Material {
  const m = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normal * ${thickness.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => `outline-${thickness}`;
  return m;
}
const OUTLINE_UNIT = outlineMaterial(0.06);
const OUTLINE_METRIC = outlineMaterial(0.012);

const FUR_SHELLS = 10;
/** Fur length: as a fraction of a unit mesh (which is then scaled), and in metres on a capsule. */
const FUR_LENGTH_UNIT = 0.14;
const FUR_LENGTH_METRIC = 0.03;

// ---------- materials per Character ----------

type Role = 'body' | 'accent' | 'trim' | 'nose' | 'eye' | 'white';

function surfaceMaterial(variant: Variant, color: number): THREE.Material {
  switch (variant) {
    case 'toon':
      return new THREE.MeshToonMaterial({ color, gradientMap: TOON_GRADIENT });
    case 'velvet':
      return new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.95,
        sheen: 1,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color(color).lerp(new THREE.Color(WHITE), 0.55),
        bumpMap: FUZZ,
        bumpScale: 1.5,
      });
    case 'fur':
      return new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.7), roughness: 1 });
    case 'capsules':
      return new THREE.MeshLambertMaterial({ color });
  }
}

function shinyMaterial(variant: Variant, color: number): THREE.Material {
  if (variant === 'toon') return new THREE.MeshToonMaterial({ color, gradientMap: TOON_GRADIENT });
  return new THREE.MeshStandardMaterial({ color, roughness: 0.25 });
}

function shellMaterial(color: number, layer: number, metric: boolean): THREE.Material {
  const t = (layer + 1) / FUR_SHELLS;
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(0.7 + 0.3 * t),
    roughness: 1,
    alphaMap: STRANDS,
    alphaTest: 0.15 + 0.8 * t,
  });
  const length = metric ? FUR_LENGTH_METRIC : FUR_LENGTH_UNIT;
  const offset = (length * t).toFixed(4);
  // Fur droops a little toward the mesh's local -y at the tips.
  const droop = (length * 0.3 * t * t).toFixed(4);
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `vec3 transformed = position + normal * ${offset} - vec3(0.0, ${droop}, 0.0);`,
    );
  };
  m.customProgramCacheKey = () => `shell-${layer}-${metric}`;
  return m;
}

// ---------- building ----------

interface PartOpts {
  readonly pos?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
  readonly rot?: readonly [number, number, number];
  /** Gets fur shells (fur look) and an outline (toon look). Eyes, noses etc. don't. */
  readonly furry?: boolean;
  readonly outline?: boolean;
}

/** One Character's drawn body: a group per body part, plus its Stun state. */
export interface CharacterLook {
  readonly parts: ReadonlyMap<BodyPartName, THREE.Object3D>;
  setStunned(stunned: boolean): void;
  dispose(): void;
}

export interface LookOptions {
  readonly variant: Variant;
  readonly species: Species;
  readonly isPlayer: boolean;
  readonly shapes: ReadonlyMap<BodyPartName, BodyShape>;
}

export function buildCharacterLook({ variant, species, isPlayer, shapes }: LookOptions): CharacterLook {
  if (variant === 'capsules') return buildCapsules(isPlayer, shapes);

  const palette = PALETTES[species];
  const colors: Readonly<Record<Role, number>> = {
    body: palette.body,
    accent: palette.accent,
    trim: palette.trim,
    nose: palette.nose,
    eye: EYE,
    white: WHITE,
  };
  const materials: Record<Role, THREE.Material> = {
    body: surfaceMaterial(variant, colors.body),
    accent: surfaceMaterial(variant, colors.accent),
    trim: surfaceMaterial(variant, colors.trim),
    nose: shinyMaterial(variant, colors.nose),
    eye: shinyMaterial(variant, colors.eye),
    white: shinyMaterial(variant, colors.white),
  };
  const shellSets = new Map<string, { readonly role: Role; readonly materials: THREE.Material[] }>();
  const shellsFor = (role: Role, metric: boolean): THREE.Material[] => {
    const key = `${role}-${metric}`;
    let set = shellSets.get(key);
    if (!set) {
      set = { role, materials: Array.from({ length: FUR_SHELLS }, (_, i) => shellMaterial(colors[role], i, metric)) };
      shellSets.set(key, set);
    }
    return set.materials;
  };

  const add = (group: THREE.Object3D, geometry: THREE.BufferGeometry, role: Role, opts: PartOpts = {}): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, materials[role]);
    if (opts.pos) mesh.position.set(...opts.pos);
    if (opts.scale) mesh.scale.set(...opts.scale);
    if (opts.rot) mesh.rotation.set(...opts.rot);
    mesh.castShadow = true;
    group.add(mesh);
    if (variant === 'toon' && (opts.outline ?? opts.furry ?? false)) {
      mesh.add(new THREE.Mesh(geometry, isMetric(geometry) ? OUTLINE_METRIC : OUTLINE_UNIT));
    }
    if (variant === 'fur' && opts.furry) {
      for (const shell of shellsFor(role, isMetric(geometry))) mesh.add(new THREE.Mesh(geometry, shell));
    }
    return mesh;
  };

  const eyesOpen: THREE.Object3D[] = [];
  const eyesX: THREE.Object3D[] = [];
  const parts = new Map<BodyPartName, THREE.Object3D>();

  for (const [part, shape] of shapes) {
    const g = new THREE.Group();
    parts.set(part, g);
    switch (part) {
      case 'head':
        buildHead(g, species, add, eyesOpen, eyesX, shape.radius * 1.5);
        break;
      case 'torso':
        add(g, SPHERE, 'body', { scale: [0.32, 0.41, 0.26], furry: true });
        add(g, SPHERE, 'accent', { pos: [0, -0.05, 0.17], scale: [0.21, 0.27, 0.11], furry: true });
        break;
      case 'pelvis':
        add(g, SPHERE, 'body', { scale: [0.27, 0.23, 0.24], furry: true });
        buildTail(g, species, add);
        break;
      case 'leftUpperArm':
      case 'rightUpperArm':
        add(g, capsule(0.105, 0.26), 'body', { furry: true });
        break;
      case 'leftForearm':
      case 'rightForearm': {
        add(g, capsule(0.095, 0.24), 'body', { furry: true });
        // Mitten paw at the Hand end (local -y, see handOnForearm in character.ts).
        add(g, SPHERE, species === 'fox' ? 'trim' : 'accent', { pos: [0, -0.2, 0.01], scale: [0.115, 0.105, 0.1], furry: true });
        break;
      }
      case 'leftLeg':
      case 'rightLeg':
        add(g, capsule(0.125, 0.48), 'body', { pos: [0, 0.05, 0], furry: true });
        add(g, SPHERE, species === 'fox' ? 'trim' : 'accent', { pos: [0, -0.34, 0.05], scale: [0.13, 0.085, 0.18], furry: true });
        break;
    }
  }

  const setOpen = (open: boolean) => {
    for (const e of eyesOpen) e.visible = open;
    for (const e of eyesX) e.visible = !open;
  };
  setOpen(true);

  const tintables: (readonly [THREE.Material, number])[] = [];
  for (const role of ['body', 'accent', 'trim', 'white'] as const) tintables.push([materials[role], colors[role]]);
  for (const { role, materials: shells } of shellSets.values()) for (const shell of shells) tintables.push([shell, colors[role]]);
  const baseColors = new Map(tintables.map(([m]) => [m, (m as THREE.MeshStandardMaterial).color.clone()]));
  let stunnedNow = false;

  return {
    parts,
    setStunned(stunned) {
      if (stunned === stunnedNow) return;
      stunnedNow = stunned;
      setOpen(!stunned);
      for (const [m] of tintables) {
        const base = baseColors.get(m);
        if (!base) continue;
        const c = (m as THREE.MeshStandardMaterial).color;
        c.copy(base);
        if (stunned) c.lerp(STUN_GREY, 0.6);
      }
    },
    dispose() {
      for (const m of Object.values(materials)) m.dispose();
      for (const set of shellSets.values()) for (const m of set.materials) m.dispose();
    },
  };
}

type Add = (group: THREE.Object3D, geometry: THREE.BufferGeometry, role: Role, opts?: PartOpts) => THREE.Mesh;

/** Head built facing +z (local), radius R (1.5x the physics head). */
function buildHead(g: THREE.Group, species: Species, add: Add, eyesOpen: THREE.Object3D[], eyesX: THREE.Object3D[], R: number): void {
  add(g, SPHERE, 'body', { scale: [R * 1.06, R * 0.96, R], furry: true });
  const front = (x: number, y: number, inset = 0) => Math.sqrt(Math.max(0, R * R - x * x - y * y)) - inset;

  // Eyes, and the X eyes a Stunned Character wears instead.
  for (const side of [1, -1]) {
    const ex = 0.085 * side;
    const ey = 0.035;
    const ez = front(ex, ey, 0.012);
    const eye = add(g, SPHERE, 'eye', { pos: [ex, ey, ez], scale: [0.034, 0.042, 0.022] });
    add(eye, SPHERE, 'white', { pos: [0.3, 0.35, 0.6], scale: [0.3, 0.3, 0.3] });
    eyesOpen.push(eye);
    const x = new THREE.Group();
    x.position.set(ex, ey, ez + 0.01);
    add(x, BOX, 'eye', { scale: [0.075, 0.016, 0.01], rot: [0, 0, Math.PI / 4] });
    add(x, BOX, 'eye', { scale: [0.075, 0.016, 0.01], rot: [0, 0, -Math.PI / 4] });
    g.add(x);
    eyesX.push(x);
  }

  // Muzzle and nose.
  const my = -0.075;
  const mz = front(0, my, 0.03);
  switch (species) {
    case 'pig': {
      add(g, CYLINDER, 'accent', { pos: [0, my, mz + 0.02], scale: [0.075, 0.06, 0.06], rot: [Math.PI / 2, 0, 0], outline: true });
      for (const side of [1, -1]) add(g, SPHERE, 'nose', { pos: [0.025 * side, my, mz + 0.052], scale: [0.014, 0.022, 0.01] });
      break;
    }
    case 'fox': {
      add(g, CONE, 'accent', { pos: [0, my, mz + 0.05], scale: [0.085, 0.16, 0.07], rot: [Math.PI / 2, 0, 0], furry: true });
      add(g, SPHERE, 'nose', { pos: [0, my, mz + 0.13], scale: [0.025, 0.02, 0.02] });
      break;
    }
    case 'dog': {
      add(g, SPHERE, 'accent', { pos: [0, my, mz + 0.03], scale: [0.11, 0.08, 0.1], furry: true });
      add(g, SPHERE, 'nose', { pos: [0, my + 0.03, mz + 0.12], scale: [0.04, 0.028, 0.025] });
      break;
    }
    default: {
      add(g, SPHERE, 'accent', { pos: [0, my, mz], scale: [0.1, 0.07, 0.07], furry: true });
      add(g, SPHERE, 'nose', { pos: [0, my + 0.025, mz + 0.06], scale: [0.03, 0.02, 0.02] });
      if (species === 'bunny') add(g, BOX, 'white', { pos: [0, my - 0.04, mz + 0.06], scale: [0.04, 0.035, 0.01] });
    }
  }

  // Ears.
  const top = R * 0.96;
  for (const side of [1, -1]) {
    switch (species) {
      case 'bear': {
        const ear = add(g, SPHERE, 'body', { pos: [0.17 * side, top * 0.78, -0.01], scale: [0.075, 0.075, 0.04], furry: true });
        add(ear, SPHERE, 'accent', { pos: [0, -0.05, 0.6], scale: [0.6, 0.6, 0.4] });
        break;
      }
      case 'cat':
      case 'fox': {
        const tall = species === 'fox' ? 0.17 : 0.13;
        const ear = add(g, CONE, 'body', { pos: [0.135 * side, top * 0.85 + tall * 0.3, 0], scale: [0.075, tall, 0.04], rot: [0, 0, -0.35 * side], furry: true });
        add(ear, CONE, species === 'fox' ? 'trim' : 'accent', { pos: [0, 0.25, 0.4], scale: [0.6, 0.5, 0.5] });
        break;
      }
      case 'bunny': {
        const ear = add(g, capsule(0.045, 0.2), 'body', { pos: [0.075 * side, top + 0.13, -0.02], scale: [1, 1, 0.55], rot: [-0.1, 0, -0.15 * side], furry: true });
        add(ear, capsule(0.045, 0.2), 'accent', { pos: [0, 0, 0.022], scale: [0.6, 0.85, 0.4] });
        break;
      }
      case 'dog':
        add(g, SPHERE, 'trim', { pos: [0.235 * side, 0.0, -0.02], scale: [0.055, 0.14, 0.1], rot: [0, 0, 0.25 * side], furry: true });
        break;
      case 'pig':
        add(g, CONE, 'trim', { pos: [0.14 * side, top * 0.85, 0.04], scale: [0.065, 0.09, 0.035], rot: [0.5, 0, -0.45 * side], furry: true });
        break;
    }
  }
}

/** A tail on the back (local -z) of the pelvis. */
function buildTail(g: THREE.Group, species: Species, add: Add): void {
  switch (species) {
    case 'bunny':
      add(g, SPHERE, 'white', { pos: [0, 0, -0.24], scale: [0.07, 0.07, 0.07], furry: true });
      break;
    case 'fox': {
      const tail = add(g, SPHERE, 'body', { pos: [0, -0.05, -0.32], scale: [0.09, 0.09, 0.2], rot: [0.5, 0, 0], furry: true });
      add(tail, SPHERE, 'accent', { pos: [0, 0, -0.75], scale: [0.7, 0.7, 0.35] });
      break;
    }
    case 'cat':
    case 'dog':
      add(g, capsule(0.035, 0.26), 'body', { pos: [0, 0.05, -0.3], rot: [-0.9, 0, 0], furry: true });
      break;
    case 'pig':
      add(g, capsule(0.015, 0.08), 'trim', { pos: [0, 0.05, -0.25], rot: [-1.0, 0, 0.6] });
      break;
    case 'bear':
      add(g, SPHERE, 'body', { pos: [0, -0.02, -0.23], scale: [0.055, 0.055, 0.05], furry: true });
      break;
  }
}

// ---------- D: the current capsules ----------

function buildCapsules(isPlayer: boolean, shapes: ReadonlyMap<BodyPartName, BodyShape>): CharacterLook {
  const normal = new THREE.MeshLambertMaterial({ color: isPlayer ? 0xf4a259 : 0x9b8fd4 });
  const stunnedMat = new THREE.MeshLambertMaterial({ color: 0xb8b8b8 });
  const visorMat = new THREE.MeshLambertMaterial({ color: 0x1d2b3a });
  const meshes: THREE.Mesh[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const parts = new Map<BodyPartName, THREE.Object3D>();
  for (const [part, shape] of shapes) {
    const geometry = shape.kind === 'sphere' ? new THREE.SphereGeometry(shape.radius, 24, 16) : new THREE.CapsuleGeometry(shape.radius, shape.halfHeight * 2, 8, 16);
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, normal);
    mesh.castShadow = true;
    meshes.push(mesh);
    if (part === 'head') {
      const visor = new THREE.Mesh(BOX, visorMat);
      visor.scale.set(shape.radius * 1.3, shape.radius * 0.4, shape.radius * 0.5);
      visor.position.set(0, shape.radius * 0.15, shape.radius * 0.75);
      mesh.add(visor);
    }
    const g = new THREE.Group();
    g.add(mesh);
    parts.set(part, g);
  }
  return {
    parts,
    setStunned(stunned) {
      for (const m of meshes) m.material = stunned ? stunnedMat : normal;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      normal.dispose();
      stunnedMat.dispose();
      visorMat.dispose();
    },
  };
}
