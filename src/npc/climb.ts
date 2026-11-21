import { NO_INPUT, TICK_RATE, type BodyPartName, type CharacterSnapshot, type HandSide, type InputCommand, type Vec3 } from '../sim';
import { grabbingTheArena, partOf } from './body';
import type { Platform } from './platform';
import { between, type Random } from './random';

/**
 * An NPC climbing back onto the Arena from the lip, the way a player does (parent spec story 11:
 * the ledge is a second chance for NPCs too). It hangs slack until its body settles, pulls itself
 * up, and jumps as the pull lifts it; it keeps pulling until its hips come up near the platform
 * top, lets go there so the jump carries the body onto the lip, and swings its Hands back to
 * pitch itself in, then walks in like any NPC near the edge. Timing it all, it reads only its own
 * body from the snapshot, feeling it at once from tick to tick.
 *
 * A jump pushes off the lip only once per Grab, so after one that falls short it Grabs the lip
 * afresh with one Hand, then tries again; falling back after letting go, its Hands catch the lip,
 * a fresh Grab to try again from. It tries for as long as it is still Grabbing the lip.
 */
export interface Climb {
  /**
   * Call once every tick with the NPC's own Character: the input for this tick while it is
   * climbing back from the lip, or undefined when it isn't (it is not hanging from the lip, nor
   * in the middle of a climb).
   */
  next(me: CharacterSnapshot): InputCommand | undefined;
}

/**
 * Before each try, it hangs slack this long (s; up to `spread` times as long, at random), letting
 * the body stop swinging: pulling up from a body still swinging seldom ends well.
 */
const SETTLE = { time: 1.4, spread: 1.4 } as const;
/**
 * Pulling up, its Hands aim this far (m) straight down below its torso, hauling the body up
 * toward them. Not out over the drop as well: that pull pushes the body in against the
 * platform's side, where its legs catch.
 */
const PULL_DOWN = 1.5;
/**
 * It only pulls up with its legs at least this far (m) out from the platform's side: pulled up
 * against the side, they catch under the platform's corner and the body stalls there. Closer in,
 * it hangs slack until they swing clear.
 */
const LEG_CLEARANCE = 0.15;
/**
 * It jumps as its hips come up at `rising` speed (m/s) or faster, no further than `belowTop` (m)
 * below the platform top, having pulled for at least `pulledFor` (s): a jump from a still hang
 * never gets the body over the lip, one riding the pull does.
 */
const JUMP_WHEN = { rising: 1, belowTop: 0.97, pulledFor: 0.15 } as const;
/** Having pulled this long (s) without its hips coming up fast, it hangs slack a while to pull afresh. */
const MOST_PULL_TIME = 2.2;
/** How long (s) it hangs slack before pulling up again. */
const SLACK_TIME = { min: 0.6, max: 1 } as const;
/** Jumping, it aims a little out over the drop as well (m), so the jump carries the body in over the lip. */
const JUMP_PULL_OUT = 0.3;
/**
 * Jumping, it lets go once its hips come up within `belowTop` (m) of the platform top, still
 * rising at least `rising` fast (m/s) and moving in over the lip at least `inward` fast (m/s):
 * the rest of the jump carries the body up onto the lip. Any slower, it would only fall back, so
 * it keeps Grabbing the lip and tries again.
 */
const LET_GO = { belowTop: 0.1, rising: 3.6, inward: 0.3 } as const;
/**
 * Having let go, it swings its Hands back to `out` (m) out over the drop from its torso and
 * `down` (m) below it: the swing pitches the body in over the lip, and if it falls back anyway
 * its Hands catch the lip for another try.
 */
const SWING_BACK = { out: 1, down: 0.5 } as const;
/** A jump whose hips sink this far (m) below the highest they reached has fallen short. */
const FALLEN_SHORT = 0.05;
/**
 * Re-grabbing for another try, it lets go of a Hand for `letGoFor` (s) before reaching it back
 * for the lip; after `mostTime` (s) it gives up on that Hand and tries again with what it has.
 */
const REGRAB = { letGoFor: 0.15, mostTime: 1.5 } as const;
/** Where on the lip it Grabs: this far (m) in from the lip's outer face, and this far below its top. */
const LIP_POINT = { inset: 0.1, depth: 0.15 } as const;
/** Climbing, with its hips this far (m) below the platform top it has dropped away from the lip: there is no climbing back. */
const DROPPED_AWAY_DEPTH = 2.2;
const HAND_SIDES: readonly HandSide[] = ['left', 'right'];
const LEGS: readonly BodyPartName[] = ['leftLeg', 'rightLeg'];
const BOTH_HANDS: Readonly<Record<HandSide, boolean>> = { left: true, right: true };

/** Each step of a climb: hang slack, pull up, jump, swing in having let go, or re-grab for another try. */
type Step =
  | { readonly phase: 'slack'; readonly until: number }
  | { readonly phase: 'pullingUp'; readonly since: number }
  | { readonly phase: 'jumping'; readonly highest: number }
  | { readonly phase: 'swingingIn' }
  | { readonly phase: 'regrabbing'; readonly hand: HandSide; readonly letGoFirst: boolean; readonly since: number };

export function createClimb(platform: Platform, random: Random): Climb {
  let tick = 0;
  /** The step of the climb under way; undefined when not climbing. */
  let step: Step | undefined;
  /** The Hand it lets go of and re-grabs with, when both are Grabbing the lip, turn about. */
  let regrabWith: HandSide = 'left';
  /** Where its own pelvis was last tick, to feel how fast it is moving. */
  let lastPelvis: Vec3 | undefined;

  /** Whether it is (still) climbing: hanging from the lip, or carrying on with a climb through a Hand slipping for a moment. */
  function climbing(me: CharacterSnapshot, pelvis: Vec3): boolean {
    const onTheLip = HAND_SIDES.some((side) => grabbingTheArena(me, side, 'lip'));
    if (onTheLip && platform.outPastTheEdge(pelvis)) return true;
    const upOnThePlatform = pelvis.y >= platform.top && !platform.outPastTheEdge(pelvis);
    return step !== undefined && !upOnThePlatform && pelvis.y > platform.top - DROPPED_AWAY_DEPTH;
  }

  function settle(): Extract<Step, { phase: 'slack' }> {
    return { phase: 'slack', until: tick + Math.round(SETTLE.time * between(random, 1, SETTLE.spread) * TICK_RATE) };
  }

  /** One tick of climbing, given how fast its hips are rising and moving in over the edge (m/s). */
  function climbStep(me: CharacterSnapshot, pelvis: Vec3, rising: number, inward: number): InputCommand {
    const out = platform.towardNearestEdge(pelvis);
    const toArena = { x: -out.x, y: 0, z: -out.z };
    const torso = partOf(me, 'torso') ?? pelvis;
    /** Below the torso, and `outward` (m) out over the drop: aiming there hauls the body up toward the Hands. */
    const pullAim = (outward: number) => ({ x: torso.x + out.x * outward, y: torso.y - PULL_DOWN, z: torso.z + out.z * outward });
    // On top of the lip in front: where it Grabs, and where its Hands rest hanging slack.
    const lipInset = platform.edgeAlong(out) - LIP_POINT.inset;
    const lipPoint = {
      x: out.x !== 0 ? out.x * lipInset : pelvis.x,
      y: platform.lipTop - LIP_POINT.depth,
      z: out.z !== 0 ? out.z * lipInset : pelvis.z,
    };
    const hangSlack: InputCommand = { ...NO_INPUT, aimPoint: lipPoint, hands: BOTH_HANDS };
    step ??= settle();

    if (step.phase === 'swingingIn') {
      if (!HAND_SIDES.some((side) => grabbingTheArena(me, side))) {
        const swingBack = { x: torso.x + out.x * SWING_BACK.out, y: torso.y - SWING_BACK.down, z: torso.z + out.z * SWING_BACK.out };
        // It let go last tick, Hand buttons up; now they are held again, to swing back and catch.
        return { ...NO_INPUT, aimPoint: swingBack, move: toArena, hands: BOTH_HANDS };
      }
      // Fallen back and caught: a fresh Grab to try again from.
      step = settle();
    }

    if (step.phase === 'slack') {
      if (tick < step.until) return hangSlack;
      step = { phase: 'pullingUp', since: tick };
    }

    if (step.phase === 'pullingUp') {
      const pulledFor = (tick - step.since) / TICK_RATE;
      if (pulledFor >= JUMP_WHEN.pulledFor && rising >= JUMP_WHEN.rising && pelvis.y >= platform.top - JUMP_WHEN.belowTop) {
        step = { phase: 'jumping', highest: pelvis.y };
        return { ...NO_INPUT, aimPoint: pullAim(JUMP_PULL_OUT), move: toArena, jump: true, hands: BOTH_HANDS };
      }
      if (pulledFor >= MOST_PULL_TIME) {
        step = { phase: 'slack', until: tick + Math.round(between(random, SLACK_TIME.min, SLACK_TIME.max) * TICK_RATE) };
        return hangSlack;
      }
      const legsOut = Math.min(...LEGS.map((part) => platform.pastTheEdge(partOf(me, part) ?? pelvis, out)));
      if (legsOut < LEG_CLEARANCE) return hangSlack;
      return { ...NO_INPUT, aimPoint: pullAim(0), hands: BOTH_HANDS };
    }

    if (step.phase === 'jumping') {
      if (pelvis.y >= platform.top - LET_GO.belowTop && rising >= LET_GO.rising && inward >= LET_GO.inward) {
        step = { phase: 'swingingIn' };
        return { ...NO_INPUT, aimPoint: pullAim(JUMP_PULL_OUT), move: toArena };
      }
      if (pelvis.y > step.highest - FALLEN_SHORT) {
        step = { phase: 'jumping', highest: Math.max(step.highest, pelvis.y) };
        return { ...NO_INPUT, aimPoint: pullAim(JUMP_PULL_OUT), move: toArena, hands: BOTH_HANDS };
      }
      // Fallen short: Grab the lip afresh for another push off it. A Hand not on the lip reaches
      // for it; with both on it, one lets go first, but never the only Hand it hangs by.
      const free = HAND_SIDES.find((side) => !grabbingTheArena(me, side));
      if (free) step = { phase: 'regrabbing', hand: free, letGoFirst: false, since: tick };
      else {
        step = { phase: 'regrabbing', hand: regrabWith, letGoFirst: true, since: tick };
        regrabWith = regrabWith === 'left' ? 'right' : 'left';
      }
    }

    // Re-grabbing: let go of the Hand (if it is Grabbing), then reach it back for the top of the lip in front.
    const { hand, letGoFirst, since } = step;
    const lettingGo = letGoFirst && tick - since < REGRAB.letGoFor * TICK_RATE;
    if ((!lettingGo && grabbingTheArena(me, hand)) || tick - since > REGRAB.mostTime * TICK_RATE) {
      step = settle();
      return hangSlack;
    }
    return { ...NO_INPUT, aimPoint: lipPoint, hands: { ...BOTH_HANDS, [hand]: !lettingGo } };
  }

  return {
    next(me) {
      tick++;
      const pelvis = partOf(me, 'pelvis');
      const wasAt = lastPelvis;
      lastPelvis = pelvis;
      if (!pelvis || !climbing(me, pelvis)) {
        step = undefined;
        return undefined;
      }
      const out = platform.towardNearestEdge(pelvis);
      const rising = wasAt ? (pelvis.y - wasAt.y) * TICK_RATE : 0;
      const inward = wasAt ? (platform.pastTheEdge(wasAt, out) - platform.pastTheEdge(pelvis, out)) * TICK_RATE : 0;
      return climbStep(me, pelvis, rising, inward);
    },
  };
}
