import {
  NO_INPUT,
  TICK_RATE,
  type Arena,
  type BodyPartName,
  type CharacterId,
  type CharacterSnapshot,
  type HandSide,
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
 * It goes after the nearest Character, closes to fighting distance and taps Punches at its
 * head, alternating Hands; with its own Stun meter high it backs off until it has drained.
 * Once its target is Stunned, or standing near the edge, it goes for a Ring-out: it steps up
 * from the side away from that edge, Grabs it with both Hands, lifts it, carries it to the edge
 * and lets go, then leaves it be for a moment rather than snatching it back.
 * Its randomness is seeded, so a given seed always plays the same.
 */

/**
 * Distance between pelvises (m) the NPC closes to before fighting: close enough that its Punches
 * land hard, not at full stretch (from 0.8 m they barely outpace the Stun meter's drain).
 */
const FIGHTING_DISTANCE = 0.65;
/** Once in range, the NPC only walks in again when the target gets further away than this (m). */
const CHASE_DISTANCE = 0.85;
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
/** Each NPC's reaction time is the tuned one times a share in this range, so NPCs vary. */
const REACTION_SPREAD = { min: 0.68, max: 1.36 } as const;
/** Each NPC's aim wobble is the tuned one times a share in this range. */
const WOBBLE_SPREAD = { min: 0.75, max: 1.25 } as const;
/** Each NPC's aggression is the tuned one give or take this much. */
const AGGRESSION_SPREAD = 0.1;
/** How often (s) the NPC's aim wobble changes: each glance lands somewhere slightly different. */
const GLANCE_TIME = 0.35;
/** How often (s) the NPC reconsiders which Character to go after... */
const RETHINK_TIME = 0.75;
/** ...give or take this share of it, so NPCs don't all reconsider in step. */
const RETHINK_SPREAD = 0.2;
/** A pelvis below this height (m) has gone over the edge: no longer in play. */
const FALLEN_HEIGHT = -1;
/** Within this distance between pelvises (m) the target is in reach: the NPC Punches. */
const PUNCH_RANGE = 1.1;
/**
 * Time (s) from one Punch to the next at middling aggression: two to three a second, like a
 * player tapping. Fully aggressive halves it; not at all aggressive makes it half as long again.
 */
const PUNCH_INTERVAL = { min: 0.33, max: 0.5 } as const;
/** How long (s) a Punch's tap holds the button: a quick click, well inside the sim's tap time, so never a Grab. */
const TAP_TIME = { min: 0.05, max: 0.1 } as const;
const HAND_SIDES: readonly HandSide[] = ['left', 'right'];
/** No Hand buttons held. */
const NO_HANDS: Readonly<Record<HandSide, boolean>> = { left: false, right: false };
/**
 * With its own Stun meter this full, the NPC backs off from its target to let it drain: from
 * 0.2 not at all aggressive to 0.6 fully aggressive (0.4 middling)...
 */
const BACK_OFF_AT = { calm: 0.2, fierce: 0.6 } as const;
/**
 * How long between its Punches, as a share of PUNCH_INTERVAL: half as long again not at all
 * aggressive, half as long fully aggressive (1 middling).
 */
const PUNCH_TEMPO = { calm: 1.5, fierce: 0.5 } as const;
/** Longest reaction time (s) an NPC can have: how far back it keeps what it has seen. */
const LONGEST_REACTION = 1;
/**
 * Mixed into its seed for the NPC's personality, a second random stream drawn apart from the
 * first, so adding personality left how a given seed plays otherwise unchanged.
 */
const PERSONALITY_STREAM = 0x9e3779b9;
/** ...and only closes in again once it has drained to this. */
const RECOVERED_AT = 0.15;
/** How far from its target (m, between pelvises) a backing-off NPC keeps. */
const BACK_OFF_DISTANCE = 2.5;
/** How close (m, horizontally) the NPC steps up to where it stands to Grab a target. */
const GRAB_DISTANCE = 0.15;
/** The slowest it steps up to Grab (share of full speed), so it still arrives rather than stalling just short. */
const LEAST_STEP_UP_SPEED = 0.2;
/** Both Hand buttons held: reaching, to Grab. */
const BOTH_HANDS: Readonly<Record<HandSide, boolean>> = { left: true, right: true };
/**
 * Carrying, the NPC goes closer to the edge than its safe line: it lets go this far (m) inside
 * the platform's edge, so the Character it carries flies on over the lip.
 */
const LET_GO_INSIDE_EDGE = 0.9;
/** Carrying, it holds the Character up this high (m above its pelvis)... */
const CARRY_HEIGHT = 1.2;
/** ...and this far out in front (m), toward the edge. */
const CARRY_REACH = 0.7;
/** After letting go of a carried Character, it leaves that Character be this long (s) rather than snatching it back. */
const LEAVE_BE_TIME = 1;
/** Having Grabbed a Character to carry, it lifts it before setting off: until its pelvis is this high (m)... */
const LIFTED_HEIGHT = 0.7;
/** ...or this long has passed (s). */
const MOST_LIFT_TIME = 0.5;
/** It steps up to a target from the side away from the target's nearest edge, this far back (m). */
const GRAB_FROM_BEHIND = 0.4;

/** Live tuning for NPCs, shared by all of them; each NPC varies a little around it. */
export interface NpcTuning {
  /** How aggressive (0 to 1): how fast it Punches, and how hurt it gets before backing off. */
  readonly aggression: number;
  /** Typical time (s) it takes to react to other Characters. */
  readonly reactionTime: number;
  /** Typical wobble (m) in its aim, along each axis. */
  readonly aimWobble: number;
}

export const DEFAULT_NPC_TUNING: NpcTuning = { aggression: 0.5, reactionTime: 0.22, aimWobble: 0.08 };

export interface NpcOptions {
  /** The Character this NPC plays. */
  readonly characterId: CharacterId;
  /** Seeds the NPC's randomness, so the same seed plays the same way every time. */
  readonly seed: number;
  /** The current NPC tuning, read every tick so changes apply at once; the defaults if omitted. */
  readonly tuning?: () => NpcTuning;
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

/**
 * The rhythm of an NPC's Punches: while the target is in reach, a quick tap now and then,
 * alternating Hands. Call `next` once a tick for that tick's Hand buttons.
 */
interface PunchRhythm {
  /** `tempo` scales the time between Punches (1 is middling; smaller is faster). */
  next(inReach: boolean, tempo: number): Readonly<Record<HandSide, boolean>>;
  /** Drop any tap under way (the NPC is out of play). */
  stop(): void;
}

function createPunchRhythm(random: Random): PunchRhythm {
  let tick = 0;
  let nextPunchAt = 0;
  let hand: HandSide = 'right';
  /** Ticks the current tap still holds its button. */
  let tapLeft = 0;
  return {
    next(inReach, tempo) {
      if (tapLeft === 0 && inReach && tick >= nextPunchAt) {
        hand = hand === 'right' ? 'left' : 'right';
        tapLeft = Math.max(1, Math.round(between(random, TAP_TIME.min, TAP_TIME.max) * TICK_RATE));
        nextPunchAt = tick + Math.round(between(random, PUNCH_INTERVAL.min, PUNCH_INTERVAL.max) * tempo * TICK_RATE);
      }
      tick++;
      // A tap under way is finished even if the target slips out of reach: letting go early is still a Punch.
      if (tapLeft === 0) return NO_HANDS;
      tapLeft--;
      return { ...NO_HANDS, [hand]: true };
    },
    stop() {
      tapLeft = 0;
    },
  };
}

/** A random offset up to `size` along each axis. */
function randomOffset(random: Random, size: number): Vec3 {
  return { x: between(random, -size, size), y: between(random, -size, size), z: between(random, -size, size) };
}

/** A value between its calm (aggression 0) and fierce (aggression 1) ends. */
function byAggression(range: { readonly calm: number; readonly fierce: number }, aggression: number): number {
  return range.calm + (range.fierce - range.calm) * aggression;
}

/** Clamped to [0, 1]. */
function unit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function createNpc(arena: Arena, { characterId, seed, tuning = () => DEFAULT_NPC_TUNING }: NpcOptions): Npc {
  const random = seededRandom(seed);
  // This NPC's personality around the shared tuning, drawn once.
  const reactionShare = between(random, REACTION_SPREAD.min, REACTION_SPREAD.max);
  const personality = seededRandom(seed ^ PERSONALITY_STREAM);
  const wobbleShare = between(personality, WOBBLE_SPREAD.min, WOBBLE_SPREAD.max);
  const aggressionShift = between(personality, -AGGRESSION_SPREAD, AGGRESSION_SPREAD);
  const glanceTicks = Math.round(GLANCE_TIME * TICK_RATE);
  const half = platformHalfSize(arena);
  /** The safe ground's half size: the NPC never walks out past it. */
  const safe = { x: half.x - EDGE_MARGIN, z: half.z - EDGE_MARGIN };

  /** Snapshots seen, newest last; the NPC sees other Characters as in the oldest, a reaction time behind. */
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
  /** Whether the NPC is keeping its distance until its Stun meter drains. */
  let lettingMeterDrain = false;
  /** The carry under way: who, toward which edge (picked as it starts), and how long it has been lifting (ticks). */
  let carry: { characterId: CharacterId; out: Vec3; liftedFor: number } | undefined;
  /** The Character it last let go of over the edge, left be until the given tick. */
  let leftBe: { characterId: CharacterId; until: number } | undefined;
  const punchRhythm = createPunchRhythm(random);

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

  /** The way to the platform edge nearest a point: a unit vector along x or z. */
  function towardNearestEdge(point: Vec3): Vec3 {
    const toX = half.x - Math.abs(point.x);
    const toZ = half.z - Math.abs(point.z);
    return toX < toZ ? { x: Math.sign(point.x) || 1, y: 0, z: 0 } : { x: 0, y: 0, z: Math.sign(point.z) || 1 };
  }

  /** Whether both of the NPC's Hands are Grabbing the given Character. */
  function holdingWithBothHands(me: CharacterSnapshot, characterId: CharacterId): boolean {
    return HAND_SIDES.every((side) => {
      const hand = me.hands[side];
      return hand.state === 'grabbing' && hand.grabbed.kind === 'character' && hand.grabbed.characterId === characterId;
    });
  }

  /** Whether a Character stands out past the safe line, near the edge. */
  function nearTheEdge(pelvis: Vec3): boolean {
    const over = overSafeLine(pelvis);
    return over.x > 0 || over.z > 0;
  }

  /** Whether to go for a Ring-out on this target: it is Stunned or near the edge, and not just let go of. */
  function goingForRingOut(target: CharacterSnapshot, targetPelvis: Vec3): boolean {
    const justLetGo = leftBe?.characterId === target.id && tick < leftBe.until;
    return !justLetGo && (target.stunned || nearTheEdge(targetPelvis));
  }

  /**
   * One tick of carrying the held target to the edge picked as the carry started: lift it first,
   * then hold it up in front and head for the edge at full speed, letting go close to the edge so
   * it flies on over the lip, and leaving it be for a moment after.
   */
  function carryStep(myPelvis: Vec3, targetId: CharacterId, targetPelvis: Vec3): InputCommand {
    carry = carry?.characterId === targetId ? carry : { characterId: targetId, out: towardNearestEdge(targetPelvis), liftedFor: 0 };
    const { out } = carry;
    const aimPoint = { x: myPelvis.x + out.x * CARRY_REACH, y: myPelvis.y + CARRY_HEIGHT, z: myPelvis.z + out.z * CARRY_REACH };
    carry.liftedFor++;
    if (targetPelvis.y < LIFTED_HEIGHT && carry.liftedFor < MOST_LIFT_TIME * TICK_RATE) {
      return { ...NO_INPUT, aimPoint, faceAimPoint: true, hands: BOTH_HANDS };
    }
    const alongOut = myPelvis.x * out.x + myPelvis.z * out.z;
    const letGoAt = (out.x !== 0 ? half.x : half.z) - LET_GO_INSIDE_EDGE;
    if (alongOut >= letGoAt) {
      leftBe = { characterId: targetId, until: tick + Math.round(LEAVE_BE_TIME * TICK_RATE) };
      carry = undefined;
      return { ...NO_INPUT, aimPoint, faceAimPoint: true };
    }
    return { ...NO_INPUT, aimPoint, faceAimPoint: true, move: out, hands: BOTH_HANDS };
  }

  /** Walking right up to a point to Grab what is there, easing off on arrival, never past the safe line. */
  function stepUpTo(myPelvis: Vec3, point: Vec3): Vec3 {
    const gap = horizontalGap(myPelvis, point);
    if (gap <= GRAB_DISTANCE) return STILL;
    const speed = Math.min(1, (gap - GRAB_DISTANCE) / EASE_IN_DISTANCE + LEAST_STEP_UP_SPEED);
    return keptOnSafeGround(myPelvis, { x: ((point.x - myPelvis.x) / gap) * speed, y: 0, z: ((point.z - myPelvis.z) / gap) * speed });
  }

  /**
   * Movement away from the target, out to the back-off distance, never past the safe line. With
   * the edge behind it, it slides sideways along the line instead of standing stuck by the target.
   */
  function keepAway(myPelvis: Vec3, targetPelvis: Vec3): Vec3 {
    const gap = horizontalGap(myPelvis, targetPelvis);
    if (gap >= BACK_OFF_DISTANCE || gap === 0) return STILL;
    const away = { x: (myPelvis.x - targetPelvis.x) / gap, y: 0, z: (myPelvis.z - targetPelvis.z) / gap };
    const sideways = [away, { x: -away.z, y: 0, z: away.x }, { x: away.z, y: 0, z: -away.x }];
    let best = STILL;
    for (const direction of sideways) {
      const move = keptOnSafeGround(myPelvis, direction);
      if (Math.hypot(move.x, move.z) > Math.hypot(best.x, best.z) + 0.25) best = move;
    }
    return best;
  }

  return {
    characterId,

    command(latest) {
      const { aggression: tunedAggression, reactionTime, aimWobble } = tuning();
      const aggression = unit(tunedAggression + aggressionShift);
      const reactionTicks = Math.min(LONGEST_REACTION, Math.max(0, reactionTime * reactionShare)) * TICK_RATE;
      // It keeps the longest reaction time's worth, so turning reaction time up takes effect at once.
      seen.push(latest);
      while (seen.length > LONGEST_REACTION * TICK_RATE + 1) seen.shift();
      // Other Characters it sees as they were a reaction time ago; its own body it feels at once.
      const snapshot = seen[Math.max(0, seen.length - 1 - Math.round(reactionTicks))] ?? latest;
      if (tick % glanceTicks === 0) wobble = randomOffset(random, Math.max(0, aimWobble * wobbleShare));
      tick++;

      const me = latest.characters.find((c) => c.id === characterId);
      // Gone over the edge (or not in the sim): nothing left to do but fall.
      const myPelvis = me && stillInPlay(me) ? partOf(me, 'pelvis') : undefined;
      if (!me || !myPelvis) {
        punchRhythm.stop();
        return NO_INPUT;
      }

      // With its Stun meter high, it keeps its distance until the meter has drained.
      if (me.stunMeter >= byAggression(BACK_OFF_AT, aggression)) lettingMeterDrain = true;
      else if (me.stunMeter <= RECOVERED_AT) lettingMeterDrain = false;

      // Staying on the Arena comes first.
      const over = overSafeLine(myPelvis);
      if (over.x > 0 || over.z > 0) backingOffEdge = true;
      else if (over.x < -BACK_INSIDE && over.z < -BACK_INSIDE) backingOffEdge = false;

      const target = chooseTarget(snapshot, myPelvis);
      const targetPelvis = target && partOf(target, 'pelvis');
      const targetHead = target && partOf(target, 'head');
      const targetTorso = target && partOf(target, 'torso');
      const facingTarget = targetHead ? { aimPoint: aimAt(targetHead), faceAimPoint: true } : {};

      // A carry under way goes on to its own let-go point, nearer the edge than the safe line.
      const ringOut = target && targetPelvis && !lettingMeterDrain && goingForRingOut(target, targetPelvis);
      if (ringOut && holdingWithBothHands(me, target.id)) {
        punchRhythm.stop();
        return carryStep(myPelvis, target.id, targetPelvis);
      }
      carry = undefined;
      // Otherwise by priority: off the edge, then away to let its Stun meter drain, then step up
      // to Grab for a Ring-out, then in to fight.
      if (ringOut && !backingOffEdge && targetTorso) {
        punchRhythm.stop();
        // From the side away from its nearest edge, so that once held it is between the NPC and that edge.
        const out = towardNearestEdge(targetPelvis);
        const standAt = { x: targetTorso.x - out.x * GRAB_FROM_BEHIND, y: targetTorso.y, z: targetTorso.z - out.z * GRAB_FROM_BEHIND };
        return { ...NO_INPUT, aimPoint: aimAt(targetTorso), faceAimPoint: true, move: stepUpTo(myPelvis, standAt), hands: BOTH_HANDS };
      }
      let move = STILL;
      let inReach = false;
      if (backingOffEdge) move = backToSafety(myPelvis);
      else if (targetPelvis && lettingMeterDrain) move = keepAway(myPelvis, targetPelvis);
      else if (targetPelvis) {
        move = approach(myPelvis, targetPelvis);
        inReach = horizontalGap(myPelvis, targetPelvis) <= PUNCH_RANGE;
      }
      return { ...NO_INPUT, ...facingTarget, move, hands: punchRhythm.next(inReach, byAggression(PUNCH_TEMPO, aggression)) };
    },
  };
}
