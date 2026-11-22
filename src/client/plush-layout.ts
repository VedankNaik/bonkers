import * as THREE from 'three';
import type { BodyPartName, BodyPlan, CharacterId, Vec3 } from '../sim';

/**
 * The toon plush look's layout: what to draw over each of a Character's body parts, as plain
 * pieces (a shape, a colour and where it sits in the part's own frame). No meshes or materials:
 * plush-look.ts builds those from it.
 *
 * Drawn joints are closed: every joint's anchor (the point both parts turn about) sits deep
 * inside the drawn body of both parts it joins, so however a limb bends the two stay overlapped.
 * Limbs are drawn from joint anchor to joint anchor, with rounded ends centred on the anchors;
 * where a part's main shape doesn't reach an anchor (neck, shoulders, waist), a ball fills it.
 */

export const SPECIES = ['bear', 'cat', 'bunny', 'dog', 'pig', 'fox'] as const;
export type Species = (typeof SPECIES)[number];

/** Colours as sRGB hex. */
export interface Palette {
  readonly body: number;
  /** Belly, muzzle, paws, inner ears. */
  readonly accent: number;
  /** Ear tips, floppy ears, dark paws. */
  readonly trim: number;
  readonly nose: number;
}

export const PALETTES: Readonly<Record<Species, Palette>> = {
  bear: { body: 0x9a6a48, accent: 0xe2c19c, trim: 0x7a5236, nose: 0x2b1d16 },
  cat: { body: 0x9aa3ad, accent: 0xf2f0ec, trim: 0x6d7680, nose: 0xe88a9a },
  bunny: { body: 0xf3ecea, accent: 0xf6c3cf, trim: 0xe8d9d6, nose: 0xe57f95 },
  dog: { body: 0xe2b57e, accent: 0xfaf1e2, trim: 0x8a5a33, nose: 0x2b1d16 },
  pig: { body: 0xf4b2c0, accent: 0xf8cdd6, trim: 0xe58ea3, nose: 0xc96a80 },
  fox: { body: 0xe8743b, accent: 0xfbf3ea, trim: 0x3a2a24, nose: 0x2b1d16 },
};

const EYE = 0x1d1b22;
const WHITE = 0xffffff;

/** The grey a Stunned Character's colours wash toward, and how far (0 none, 1 all the way). */
const STUN_GREY = 0xb8b8b8;
const STUN_WASH = 0.6;

/** A colour (sRGB hex) washed toward grey, as a Stunned Character is drawn. */
export function stunnedColor(color: number): number {
  let washed = 0;
  for (const shift of [16, 8, 0]) {
    const from = (color >> shift) & 0xff;
    const to = (STUN_GREY >> shift) & 0xff;
    washed |= Math.round(from + (to - from) * STUN_WASH) << shift;
  }
  return washed;
}

/**
 * The species a Character is drawn as. The player is a bear (until players choose); everyone
 * else gets one picked from their id, so a Character keeps its species for as long as it exists.
 */
export function speciesFor(id: CharacterId, playerId: CharacterId): Species {
  if (id === playerId) return 'bear';
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return SPECIES[hash % SPECIES.length] ?? 'bear';
}

/** Unit shapes (radius or size 1), and capsules sized in metres; all run along y. */
export type PieceShape =
  | { readonly kind: 'sphere' }
  | { readonly kind: 'cone' }
  | { readonly kind: 'cylinder' }
  | { readonly kind: 'box' }
  | { readonly kind: 'capsule'; readonly radius: number; readonly length: number };

type Triple = readonly [number, number, number];

/** One drawn shape: scaled, then rotated (Euler XYZ), then moved, in its part's frame. */
export interface Piece {
  readonly shape: PieceShape;
  readonly color: number;
  readonly position: Triple;
  readonly rotation: Triple;
  readonly scale: Triple;
  /** Drawn with a dark outline; small details on a surface (eyes, noses, inner ears) aren't. */
  readonly outlined: boolean;
}

export interface PartLayout {
  /** Always drawn. */
  readonly body: readonly Piece[];
  /** Drawn while not Stunned (the head's eyes). */
  readonly whileNotStunned: readonly Piece[];
  /** Drawn while Stunned instead (the head's X eyes). */
  readonly whileStunned: readonly Piece[];
}

/** A part's layout while it is being laid out. */
interface PartLayoutDraft {
  readonly body: Piece[];
  readonly whileNotStunned: Piece[];
  readonly whileStunned: Piece[];
}

export type PlushLayout = Readonly<Record<BodyPartName, PartLayout>>;

/** The plush head's radius over the physics head's. */
const HEAD_SCALE = 1.5;
/** Shape factors from the physics shapes: plush bodies are chunkier than the bodies they ride on. */
const TORSO_SIZE: Triple = [0.34, 0.42, 0.27];
const PELVIS_SIZE: Triple = [0.27, 0.23, 0.24];
const UPPER_ARM_RADIUS = 0.105;
const FOREARM_RADIUS = 0.095;
const LEG_RADIUS = 0.125;
const NECK_RADIUS = 0.1;
const SHOULDER_RADIUS = 0.115;
const WAIST_RADIUS = 0.17;

const SPHERE: PieceShape = { kind: 'sphere' };
const CONE: PieceShape = { kind: 'cone' };
const CYLINDER: PieceShape = { kind: 'cylinder' };
const BOX: PieceShape = { kind: 'box' };
const capsule = (radius: number, length: number): PieceShape => ({ kind: 'capsule', radius, length });

interface PieceOpts {
  readonly position?: Triple;
  readonly rotation?: Triple;
  readonly scale?: Triple;
  readonly outlined?: boolean;
}

function piece(shape: PieceShape, color: number, { position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1], outlined = true }: PieceOpts = {}): Piece {
  return { shape, color, position, rotation, scale, outlined };
}

/** A detail on a piece's surface, placed and sized in that piece's unit frame (unrotated). */
function detailOn(parent: Piece, shape: PieceShape, color: number, { position = [0, 0, 0], scale = [1, 1, 1] }: Pick<PieceOpts, 'position' | 'scale'>): Piece {
  const [sx, sy, sz] = parent.scale;
  const offset = new THREE.Vector3(position[0] * sx, position[1] * sy, position[2] * sz).applyEuler(new THREE.Euler(...parent.rotation));
  return piece(shape, color, {
    position: [parent.position[0] + offset.x, parent.position[1] + offset.y, parent.position[2] + offset.z],
    rotation: parent.rotation,
    scale: [sx * scale[0], sy * scale[1], sz * scale[2]],
    outlined: false,
  });
}

/** A ball of radius r at a point. */
function ball(color: number, at: Vec3, r: number): Piece {
  return piece(SPHERE, color, { position: [at.x, at.y, at.z], scale: [r, r, r] });
}

/** A limb along a part's y axis from y = top to y = bottom, its rounded ends centred on both. */
function limb(color: number, top: number, bottom: number, radius: number): Piece {
  return piece(capsule(radius, top - bottom), color, { position: [0, (top + bottom) / 2, 0] });
}

const LIMBS: readonly BodyPartName[] = ['leftUpperArm', 'rightUpperArm', 'leftForearm', 'rightForearm', 'leftLeg', 'rightLeg'];

/** The toon plush layout for a species, drawn over a body plan's parts. */
export function plushLayout(species: Species, plan: BodyPlan): PlushLayout {
  const palette = PALETTES[species];
  const pawColor = species === 'fox' ? palette.trim : palette.accent;

  /** A joint's anchor in a part's frame (parts are unrotated in the plan). */
  const anchorIn = (part: BodyPartName, anchor: Vec3): Vec3 => {
    const c = plan.parts[part].center;
    return { x: anchor.x - c.x, y: anchor.y - c.y, z: anchor.z - c.z };
  };
  const parentJoint = (part: BodyPartName) => plan.joints.find((joint) => joint.child === part);
  const childJoints = (part: BodyPartName) => plan.joints.filter((joint) => joint.parent === part);
  const physicsHalfLength = (part: BodyPartName): number => {
    const shape = plan.parts[part].shape;
    return shape.kind === 'capsule' ? shape.halfHeight : 0;
  };

  const layout = {} as Record<BodyPartName, PartLayoutDraft>;
  for (const part of Object.keys(plan.parts) as BodyPartName[]) layout[part] = { body: [], whileNotStunned: [], whileStunned: [] };

  // Head, its joint (the neck) well inside it.
  const head = plan.parts.head.shape;
  buildHead(layout.head, species, palette, head.radius * HEAD_SCALE);

  // Torso, with balls filling out to the neck and shoulders it doesn't reach.
  layout.torso.body.push(piece(SPHERE, palette.body, { scale: TORSO_SIZE }));
  layout.torso.body.push(piece(SPHERE, palette.accent, { position: [0, -0.05, 0.18], scale: [0.22, 0.28, 0.11] }));
  for (const joint of childJoints('torso')) {
    const at = anchorIn('torso', joint.anchor);
    layout.torso.body.push(ball(palette.body, at, joint.child === 'head' ? NECK_RADIUS : SHOULDER_RADIUS));
  }

  // Pelvis, with a waist ball up to the spine joint; the hips are inside it.
  layout.pelvis.body.push(piece(SPHERE, palette.body, { scale: PELVIS_SIZE }));
  const spine = childJoints('pelvis').find((joint) => joint.child === 'torso');
  if (spine) layout.pelvis.body.push(ball(palette.body, anchorIn('pelvis', spine.anchor), WAIST_RADIUS));
  buildTail(layout.pelvis.body, species, palette);

  // Limbs run from the joint they hang from to the next joint down, or to their far end.
  for (const part of LIMBS) {
    const joint = parentJoint(part);
    if (!joint) continue;
    const top = anchorIn(part, joint.anchor).y;
    const next = childJoints(part)[0];
    const half = physicsHalfLength(part);
    const isForearm = part === 'leftForearm' || part === 'rightForearm';
    const isLeg = part === 'leftLeg' || part === 'rightLeg';
    const radius = isLeg ? LEG_RADIUS : isForearm ? FOREARM_RADIUS : UPPER_ARM_RADIUS;
    // A forearm ends at its Hand (the bottom of its physics capsule); a leg stops above its foot.
    const bottom = next ? anchorIn(part, next.anchor).y : isLeg ? -half + LEG_RADIUS - 0.03 : -half;
    layout[part].body.push(limb(palette.body, top, bottom, radius));
    if (isForearm) {
      // A mitten paw around the Hand.
      layout[part].body.push(piece(SPHERE, pawColor, { position: [0, -half - 0.05, 0.01], scale: [0.115, 0.105, 0.1] }));
    }
    if (isLeg) {
      // A foot at the bottom, reaching forward, its sole at the bottom of the physics leg.
      const sole = -half - plan.parts[part].shape.radius;
      layout[part].body.push(piece(SPHERE, pawColor, { position: [0, sole + 0.085, 0.05], scale: [0.13, 0.085, 0.18] }));
    }
  }

  return layout;
}

/** The head, facing +z, of radius r. */
function buildHead(head: PartLayoutDraft, species: Species, palette: Palette, r: number): void {
  head.body.push(piece(SPHERE, palette.body, { scale: [r * 1.06, r * 0.96, r] }));
  /** How far forward the head's surface is at (x, y), less an inset. */
  const front = (x: number, y: number, inset = 0) => Math.sqrt(Math.max(0, r * r - x * x - y * y)) - inset;

  // Eyes, and the X eyes a Stunned Character wears instead.
  for (const side of [1, -1]) {
    const eyeX = 0.085 * side;
    const eyeY = 0.035;
    const eyeZ = front(eyeX, eyeY, 0.012);
    const eye = piece(SPHERE, EYE, { position: [eyeX, eyeY, eyeZ], scale: [0.034, 0.042, 0.022], outlined: false });
    head.whileNotStunned.push(eye, detailOn(eye, SPHERE, WHITE, { position: [0.3, 0.35, 0.6], scale: [0.3, 0.3, 0.3] }));
    for (const turn of [1, -1]) {
      head.whileStunned.push(piece(BOX, EYE, { position: [eyeX, eyeY, eyeZ + 0.01], rotation: [0, 0, (turn * Math.PI) / 4], scale: [0.075, 0.016, 0.01], outlined: false }));
    }
  }

  // Muzzle and nose.
  const muzzleY = -0.075;
  const muzzleZ = front(0, muzzleY, 0.03);
  switch (species) {
    case 'pig':
      head.body.push(piece(CYLINDER, palette.accent, { position: [0, muzzleY, muzzleZ + 0.02], rotation: [Math.PI / 2, 0, 0], scale: [0.075, 0.06, 0.06] }));
      for (const side of [1, -1]) head.body.push(piece(SPHERE, palette.nose, { position: [0.025 * side, muzzleY, muzzleZ + 0.052], scale: [0.014, 0.022, 0.01], outlined: false }));
      break;
    case 'fox':
      head.body.push(piece(CONE, palette.accent, { position: [0, muzzleY, muzzleZ + 0.05], rotation: [Math.PI / 2, 0, 0], scale: [0.085, 0.16, 0.07] }));
      head.body.push(piece(SPHERE, palette.nose, { position: [0, muzzleY, muzzleZ + 0.13], scale: [0.025, 0.02, 0.02], outlined: false }));
      break;
    case 'dog':
      head.body.push(piece(SPHERE, palette.accent, { position: [0, muzzleY, muzzleZ + 0.03], scale: [0.11, 0.08, 0.1] }));
      head.body.push(piece(SPHERE, palette.nose, { position: [0, muzzleY + 0.03, muzzleZ + 0.12], scale: [0.04, 0.028, 0.025], outlined: false }));
      break;
    default:
      head.body.push(piece(SPHERE, palette.accent, { position: [0, muzzleY, muzzleZ], scale: [0.1, 0.07, 0.07] }));
      head.body.push(piece(SPHERE, palette.nose, { position: [0, muzzleY + 0.025, muzzleZ + 0.06], scale: [0.03, 0.02, 0.02], outlined: false }));
      if (species === 'bunny') head.body.push(piece(BOX, WHITE, { position: [0, muzzleY - 0.04, muzzleZ + 0.06], scale: [0.04, 0.035, 0.01], outlined: false }));
  }

  // Ears.
  const top = r * 0.96;
  for (const side of [1, -1]) {
    switch (species) {
      case 'bear': {
        const ear = piece(SPHERE, palette.body, { position: [0.17 * side, top * 0.78, -0.01], scale: [0.075, 0.075, 0.04] });
        head.body.push(ear, detailOn(ear, SPHERE, palette.accent, { position: [0, -0.05, 0.6], scale: [0.6, 0.6, 0.4] }));
        break;
      }
      case 'cat':
      case 'fox': {
        const tall = species === 'fox' ? 0.17 : 0.13;
        const ear = piece(CONE, palette.body, { position: [0.135 * side, top * 0.85 + tall * 0.3, 0], rotation: [0, 0, -0.35 * side], scale: [0.075, tall, 0.04] });
        head.body.push(ear, detailOn(ear, CONE, species === 'fox' ? palette.trim : palette.accent, { position: [0, 0.25, 0.4], scale: [0.6, 0.5, 0.5] }));
        break;
      }
      case 'bunny': {
        const ear = piece(capsule(0.045, 0.2), palette.body, { position: [0.075 * side, top + 0.13, -0.02], rotation: [-0.1, 0, -0.15 * side], scale: [1, 1, 0.55] });
        head.body.push(ear, detailOn(ear, capsule(0.045, 0.2), palette.accent, { position: [0, 0, 0.022], scale: [0.6, 0.85, 0.4] }));
        break;
      }
      case 'dog':
        head.body.push(piece(SPHERE, palette.trim, { position: [0.235 * side, 0, -0.02], rotation: [0, 0, 0.25 * side], scale: [0.055, 0.14, 0.1] }));
        break;
      case 'pig':
        head.body.push(piece(CONE, palette.trim, { position: [0.14 * side, top * 0.85, 0.04], rotation: [0.5, 0, -0.45 * side], scale: [0.065, 0.09, 0.035] }));
        break;
    }
  }
}

/** A tail on the back (-z) of the pelvis. */
function buildTail(pelvis: Piece[], species: Species, palette: Palette): void {
  switch (species) {
    case 'bunny':
      pelvis.push(piece(SPHERE, WHITE, { position: [0, 0, -0.24], scale: [0.07, 0.07, 0.07] }));
      break;
    case 'fox': {
      const tail = piece(SPHERE, palette.body, { position: [0, -0.05, -0.32], rotation: [0.5, 0, 0], scale: [0.09, 0.09, 0.2] });
      pelvis.push(tail, detailOn(tail, SPHERE, palette.accent, { position: [0, 0, -0.75], scale: [0.7, 0.7, 0.35] }));
      break;
    }
    case 'cat':
    case 'dog':
      pelvis.push(piece(capsule(0.035, 0.26), palette.body, { position: [0, 0.05, -0.3], rotation: [-0.9, 0, 0] }));
      break;
    case 'pig':
      pelvis.push(piece(capsule(0.015, 0.08), palette.trim, { position: [0, 0.05, -0.25], rotation: [-1.0, 0, 0.6], outlined: false }));
      break;
    case 'bear':
      pelvis.push(piece(SPHERE, palette.body, { position: [0, -0.02, -0.23], scale: [0.055, 0.055, 0.05] }));
      break;
  }
}
