import {
  NO_INPUT,
  TICK_RATE,
  type Arena,
  type BodyPartName,
  type CharacterId,
  type CharacterSnapshot,
  type InputCommand,
  type Snapshot,
  type Vec3,
} from '../sim';
import { between, seededRandom, type Random } from './random';

/**
 * An NPC (GLOSSARY): a controller that plays one Character the way a player would. Each tick
 * it reads the public Snapshot, the same picture a player has, and produces the same kind of
 * InputCommand a player's controls do; it never sees inside the sim.
 *
 * Human limits make it play like a person rather than a machine:
 * - it reacts to other Characters as it saw them a moment ago (its own body it feels at once);
 * - its aim wobbles a little;
 * - it sticks with the Character it is going after for a while, rather than changing its mind
 *   every tick.
 * Its randomness is seeded, so a given seed always plays the same.
 */

/** Distance between pelvises (m) the NPC closes to before fighting: within a Punch's reach, but clear of the other's arms. */
const FIGHTING_DISTANCE = 0.8;
/** Once in range, the NPC only walks in again when the target gets further away than this (m). */
const CHASE_DISTANCE = 1.0;
/**
 * Over this last stretch before fighting distance (m) the NPC eases off the movement input:
 * at full walking speed it would carry on most of a metre after letting go.
 */
const EASE_IN_DISTANCE = 1.2;
/** How far inside the platform's edge (m) the NPC's safe ground ends: it never walks out past that line. */
const EDGE_MARGIN = 1.5;
/** Over this last stretch before the safe line (m) the NPC eases off any movement heading out over it. */
const EDGE_EASE_DISTANCE = 1.2;
/** Having strayed past the safe line, the NPC walks back until it is this far inside it (m). */
const BACK_INSIDE = 0.5;
/** Range of reaction times (s) an NPC is given: how old its picture of other Characters is. */
const REACTION_TIME = { min: 0.15, max: 0.3 } as const;
/** How far (m) the NPC's aim wobbles off what it aims at, along each axis. */
const AIM_WOBBLE = 0.08;
/** How often (s) the NPC's aim wobble changes: each glance lands somewhere slightly different. */
const GLANCE_TIME = 0.35;
/** How often (s) the NPC reconsiders which Character to go after... */
const RETHINK_TIME = 0.75;
/** ...give or take this share of it, so NPCs don't all reconsider in step. */
const RETHINK_SPREAD = 0.2;
/** A pelvis below this height (m) has gone over the edge: no longer in play. */
const FALLEN_HEIGHT = -1;

export interface NpcOptions {
  /** The Character this NPC plays. */
  readonly characterId: CharacterId;
  /** Seeds the NPC's randomness, so the same seed plays the same way every time. */
  readonly seed: number;
}

export interface Npc {
  readonly characterId: CharacterId;
  /** The input for the Character this tick, given the latest snapshot. */
  command(snapshot: Snapshot): InputCommand;
}

const STILL: Vec3 = { x: 0, y: 0, z: 0 };

function partOf(character: CharacterSnapshot, part: BodyPartName): Vec3 | undefined {
  return character.bodies.find((b) => b.part === part)?.position;
}

function horizontalGap(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Whether a Character is still on (or just above) the Arena, rather than gone over the edge. */
function stillInPlay(character: CharacterSnapshot): boolean {
  const pelvis = partOf(character, 'pelvis');
  return pelvis !== undefined && pelvis.y > FALLEN_HEIGHT;
}

/** Half the platform's size along x and z (m): its edges, measured from the Arena's centre. */
function platformHalfSize(arena: Arena): { readonly x: number; readonly z: number } {
  const platform = arena.boxes.find((box) => box.kind === 'platform');
  if (!platform) throw new Error('an NPC needs an Arena with a platform to stand on');
  return { x: platform.halfExtents.x, z: platform.halfExtents.z };
}

/** A random offset up to `size` along each axis. */
function randomOffset(random: Random, size: number): Vec3 {
  return { x: between(random, -size, size), y: between(random, -size, size), z: between(random, -size, size) };
}

export function createNpc(arena: Arena, { characterId, seed }: NpcOptions): Npc {
  const random = seededRandom(seed);
  const reactionTicks = Math.round(between(random, REACTION_TIME.min, REACTION_TIME.max) * TICK_RATE);
  const glanceTicks = Math.round(GLANCE_TIME * TICK_RATE);
  const half = platformHalfSize(arena);
  /** The safe ground's half size: the NPC never walks out past it. */
  const safe = { x: half.x - EDGE_MARGIN, z: half.z - EDGE_MARGIN };

  /** Snapshots seen, newest last; the NPC sees other Characters as in the oldest, `reactionTicks` behind. */
  const seen: Snapshot[] = [];
  let tick = 0;
  /** The Character it is going after, and when it next reconsiders. */
  let targetId: CharacterId | undefined;
  let rethinkAt = 0;
  /** The current glance's aim wobble. */
  let wobble: Vec3 = STILL;
  /** Whether the NPC is walking in on its target (rather than standing at fighting distance). */
  let closingIn = true;
  /** Whether the NPC is walking back from the edge to safe ground. */
  let backingOffEdge = false;

  /** How far outside the safe ground the pelvis is along each axis (m; negative inside). */
  function overSafeLine(pelvis: Vec3) {
    return { x: Math.abs(pelvis.x) - safe.x, z: Math.abs(pelvis.z) - safe.z };
  }

  /** Movement straight back toward the safe ground, from past its edge. */
  function backToSafety(pelvis: Vec3): Vec3 {
    const over = overSafeLine(pelvis);
    const x = over.x > -BACK_INSIDE ? -Math.sign(pelvis.x) : 0;
    const z = over.z > -BACK_INSIDE ? -Math.sign(pelvis.z) : 0;
    const length = Math.hypot(x, z);
    return length > 0 ? { x: x / length, y: 0, z: z / length } : STILL;
  }

  /** Movement with anything heading out past the safe line taken out, eased off as the line nears. */
  function keptOnSafeGround(pelvis: Vec3, move: Vec3): Vec3 {
    const over = overSafeLine(pelvis);
    const allow = (component: number, position: number, overBy: number) => {
      const outward = Math.sign(component) === Math.sign(position);
      if (!outward) return component;
      return component * Math.min(1, Math.max(0, -overBy / EDGE_EASE_DISTANCE));
    };
    return { x: allow(move.x, pelvis.x, over.x), y: 0, z: allow(move.z, pelvis.z, over.z) };
  }

  /** The Character to go after: the current one while it lasts, the nearest when it is time to reconsider. */
  function chooseTarget(snapshot: Snapshot, myPelvis: Vec3): CharacterSnapshot | undefined {
    const current = snapshot.characters.find((c) => c.id === targetId);
    if (current && stillInPlay(current) && tick < rethinkAt) return current;
    let nearest: { character: CharacterSnapshot; gap: number } | undefined;
    for (const other of snapshot.characters) {
      const pelvis = partOf(other, 'pelvis');
      if (other.id === characterId || !pelvis || !stillInPlay(other)) continue;
      const gap = horizontalGap(myPelvis, pelvis);
      if (!nearest || gap < nearest.gap) nearest = { character: other, gap };
    }
    targetId = nearest?.character.id;
    rethinkAt = tick + Math.round(RETHINK_TIME * between(random, 1 - RETHINK_SPREAD, 1 + RETHINK_SPREAD) * TICK_RATE);
    return nearest?.character;
  }

  /** Where the NPC aims at a point: there, give or take this glance's wobble. */
  function aimAt(point: Vec3): Vec3 {
    return { x: point.x + wobble.x, y: point.y + wobble.y, z: point.z + wobble.z };
  }

  /** Walking in on the target until at fighting distance, easing off on arrival, never past the safe line. */
  function approach(myPelvis: Vec3, targetPelvis: Vec3): Vec3 {
    const gap = horizontalGap(myPelvis, targetPelvis);
    if (gap > CHASE_DISTANCE) closingIn = true;
    else if (gap <= FIGHTING_DISTANCE) closingIn = false;
    // Right on top of each other there is no direction to walk in.
    if (!closingIn || gap === 0) return STILL;
    const speed = Math.min(1, Math.max(0, (gap - FIGHTING_DISTANCE) / EASE_IN_DISTANCE));
    const toward = { x: ((targetPelvis.x - myPelvis.x) / gap) * speed, y: 0, z: ((targetPelvis.z - myPelvis.z) / gap) * speed };
    return keptOnSafeGround(myPelvis, toward);
  }

  return {
    characterId,

    command(latest) {
      seen.push(latest);
      if (seen.length > reactionTicks + 1) seen.shift();
      // Other Characters it sees as they were a reaction time ago; its own body it feels at once.
      const snapshot = seen[0] ?? latest;
      if (tick % glanceTicks === 0) wobble = randomOffset(random, AIM_WOBBLE);
      tick++;

      const me = latest.characters.find((c) => c.id === characterId);
      // Gone over the edge (or not in the sim): nothing left to do but fall.
      const myPelvis = me && stillInPlay(me) ? partOf(me, 'pelvis') : undefined;
      if (!myPelvis) return NO_INPUT;

      // Staying on the Arena comes first.
      const over = overSafeLine(myPelvis);
      if (over.x > 0 || over.z > 0) backingOffEdge = true;
      else if (over.x < -BACK_INSIDE && over.z < -BACK_INSIDE) backingOffEdge = false;

      const target = chooseTarget(snapshot, myPelvis);
      const targetPelvis = target && partOf(target, 'pelvis');
      const targetHead = target && partOf(target, 'head');
      const facingTarget = targetHead ? { aimPoint: aimAt(targetHead), faceAimPoint: true } : {};
      if (backingOffEdge) return { ...NO_INPUT, ...facingTarget, move: backToSafety(myPelvis) };
      if (!targetPelvis) return NO_INPUT;
      return { ...NO_INPUT, ...facingTarget, move: approach(myPelvis, targetPelvis) };
    },
  };
}
