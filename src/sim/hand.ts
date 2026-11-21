import RAPIER from '@dimforge/rapier3d-compat';
import type { GrabTargets } from './grab-targets';
import { ANGULAR_AXES, createMotorisedJoint, LINEAR_AXES } from './joints';
import type { CharacterId, GrabTarget, HandSnapshot, Tuning, Vec3 } from './types';
import { add, clampLength, isFiniteVec, length, localPoint, scale, sub, worldPoint } from './vec';

/**
 * One Hand (GLOSSARY): the end of a Character's forearm.
 *
 * Held, the arm goes slack and a muscle force pulls the Hand toward the Aim point, pushing
 * back on the torso at the shoulder. Held past a tap and touching a Character or the Arena,
 * it Grabs: a temporary physical joint that slips off if pulled harder than the Grab
 * strength. Released, the joint goes and the arm returns to the standing pose.
 *
 * Tapped (released within the tap time), it Punches instead, never Grabbing: a much
 * stronger muscle first draws the Hand up to the chamber in front of the chin, then strikes
 * through the strike point, so the Punch flies in level over the chest rather than swinging
 * up into it. The strike point is the head of another Character within reach and roughly
 * where the Hand aims (picked once, as the strike begins, and followed if it moves), or else
 * the Aim point.
 *
 * Raised (raise-hands), the Hand reaches up overhead instead of toward the Aim point, held or
 * not; only a held Hand Grabs, and a tap still Punches (up there). A Grab held while raised
 * keeps pulling up there too, so pulling down (a pull-up) means letting raise-hands go.
 *
 * The muscle is internal (Hand and torso pushed equally and oppositely), so reaching and
 * Punching never move the Character by themselves; pulling on something it has Grabbed
 * does. That is all a throw (swing, then let go) or a pull-up (Grab the lip, pull down) needs.
 */

/** How far the Hand reaches from the shoulder: about the arm's straightened length (m). */
const ARM_REACH = 0.85;
/** Stiffness of the muscle pulling the Hand toward where it reaches, for the arm's own mass (1/s^2). */
const REACH_STIFFNESS = 300;
/** Damping of the Hand's movement relative to the torso while reaching (1/s). */
const REACH_DAMPING = 30;
/** A press released within this long (s) is a tap, so a Punch; held longer, the Hand may Grab. */
const TAP_TIME = 0.2;
/** How long a Punch lasts after the tap, chambering then striking (s). */
const PUNCH_TIME = 0.3;
/** How long a Punch draws the Hand up to the chamber before striking (s). */
const PUNCH_CHAMBER_TIME = 0.08;
/** How far in front of the shoulder, level toward the Aim point, the chamber is (m). */
const CHAMBER_FORWARD = 0.15;
/** How far above the shoulder the chamber is (m): about chin height, over the chest. */
const CHAMBER_UP = 0.3;
/** How far past its strike point a strike drives the Hand (m), so it is still driving forward when it lands. */
const STRIKE_PAST = 0.2;
/** How far from the shoulder (m) a head can be for a Punch to strike at it: a little past arm's reach. */
const PUNCH_SEEK_RANGE = 1.2;
/**
 * How far off the line from the shoulder to the Aim point (radians) a head can be for a Punch
 * to strike at it: wide enough that aiming at someone's chest still goes for their head.
 */
const PUNCH_SEEK_CONE = (60 * Math.PI) / 180;
/** Stiffness of the muscle swinging a Punch, for the arm's own mass (1/s^2). */
const PUNCH_STIFFNESS = 1200;
/** Damping of the Hand's movement relative to the torso while Punching (1/s). */
const PUNCH_DAMPING = 20;
/**
 * Where a raised Hand reaches: this far above its shoulder and this far in front of it (m),
 * along the way the torso faces. Not straight up: pulling the end of a hanging arm straight up
 * would only fold it.
 */
const RAISED_UP = 0.8;
const RAISED_FORWARD = 0.3;
/** Joint damping left in a slack (reaching, grabbing or punching) arm, so it doesn't flail (1/s). */
const SLACK_ARM_DAMPING = 5;
/** Contacts closer than this (m) count as the Hand touching something. */
const TOUCH_DISTANCE = 0.02;
/**
 * Stiffness of a Grab's joint, per newton of the Character's weight (1/m), so it is stiff
 * whatever the Character weighs. Force-based (unlike the body's acceleration-based motors)
 * because its force limit, the Grab strength, is a force.
 */
const GRAB_JOINT_STIFFNESS = 5000;
/** Damping of a Grab's joint, per newton of the Character's weight (s/m). */
const GRAB_JOINT_DAMPING = 200;
/** A Grab's joint stretched further than this (m) has slipped off, and the Grab ends. */
const GRAB_SLIP_DISTANCE = 0.25;
/** Generic joint with no axes locked: all a Grab's holding force comes from its motors. */
const NO_LOCKED_AXES = 0 as RAPIER.JointAxesMask;
/** The identity rotation, for the Punch's head-seeking query ball. */
const NO_ROTATION: RAPIER.Rotation = { x: 0, y: 0, z: 0, w: 1 };

export interface HandParts {
  readonly world: RAPIER.World;
  readonly torso: RAPIER.RigidBody;
  readonly upperArm: RAPIER.RigidBody;
  readonly forearm: RAPIER.RigidBody;
  readonly forearmCollider: RAPIER.Collider;
  /** Torso to upper arm, and upper arm to forearm. */
  readonly shoulder: RAPIER.SphericalImpulseJoint;
  readonly elbow: RAPIER.SphericalImpulseJoint;
  /** Shoulder joint position in the torso's local frame. */
  readonly shoulderOnTorso: Vec3;
  /** The Hand's position in the forearm's local frame: its far end. */
  readonly handOnForearm: Vec3;
  /** The whole Character's weight (N): reach, Punch and Grab forces are multiples of it. */
  readonly characterWeight: number;
  /** What each collider is: Grab targets, and the heads a Punch strikes at. */
  readonly grabTargets: GrabTargets;
  /** The Character's own colliders, which its Hands never grab or strike at. */
  readonly isOwnCollider: (collider: RAPIER.Collider) => boolean;
}

export interface Hand {
  /** Reach, Grab, Punch or let go for one tick, for dt seconds; call before the world steps. */
  drive(held: boolean, aimPoint: Vec3, raised: boolean, tuning: Tuning, dt: number): void;
  /** Where this Hand is reaching (held past the tap time, Grabbing or not), or undefined if it isn't. */
  reachingFor(): Vec3 | undefined;
  /** Whether this Hand is Grabbing the Arena (the Character is hanging on, or holding the floor). */
  grabbingArena(): boolean;
  /** Whether the Character may push off the Arena this Hand has Grabbed: once per Grab. */
  canPushOffArena(): boolean;
  /** Use up this Grab's push off the Arena. */
  pushOffArena(): void;
  /** Let go of everything at once (the Character is Stunned): any Grab, reach or Punch ends. */
  letGo(): void;
  /** End this Hand's Grab if it has the given Character (e.g. before that Character is destroyed). */
  releaseIfGrabbing(characterId: CharacterId): void;
  snapshot(): HandSnapshot;
}

/** How the arm's muscle drives the Hand. */
interface Muscle {
  /** 1/s^2, for the arm's own mass. */
  readonly stiffness: number;
  /** 1/s, of the Hand's movement relative to the torso. */
  readonly damping: number;
  /** Strongest force it pulls with (N). */
  readonly maxForce: number;
}

interface Grab {
  readonly target: GrabTarget;
  readonly joint: RAPIER.SphericalImpulseJoint;
  readonly other: RAPIER.RigidBody;
  /** Where the Grab is anchored, in the grabbed body's local frame. */
  readonly anchorOnOther: Vec3;
  /** Whether the Character has already pushed off the Arena with this Grab. */
  pushedOff: boolean;
}

export function createHand(parts: HandParts): Hand {
  const { world, torso, upperArm, forearm, forearmCollider, shoulder, elbow, grabTargets } = parts;
  const armMass = upperArm.mass() + forearm.mass();
  const seekArea = new RAPIER.Ball(PUNCH_SEEK_RANGE);
  let held = false;
  /** Whether the Hands are raised overhead this tick. */
  let raised = false;
  /** How long the button has been held this press (s); 0 while released. */
  let heldFor = 0;
  /** How much longer the current Punch lasts (s); 0 when not Punching. */
  let punchLeft = 0;
  /** After letting go of everything, a button still held counts for nothing until it is released. */
  let ignoringUntilReleased = false;
  /** Likewise raise-hands, still held after letting go of everything, until it is released. */
  let raiseIgnoredUntilReleased = false;
  /** The head the current Punch's strike is at, picked as the strike begins; undefined to strike at the Aim point. */
  let struckHead: number | undefined;
  /** Whether the current Punch's strike has begun (and so its head, if any, been picked). */
  let striking = false;
  let grab: Grab | undefined;
  /** Where the Hand reached for this tick, while reaching. */
  let reachingTo: Vec3 | undefined;

  function release(): void {
    if (!grab) return;
    world.removeImpulseJoint(grab.joint, true);
    grab = undefined;
  }

  /** Slack while in use, so the muscle can move the arm; the standing pose otherwise. */
  function configureArm(tuning: Tuning): void {
    const inUse = held || raised || punchLeft > 0;
    const [stiffness, damping] = inUse ? [0, SLACK_ARM_DAMPING] : [tuning.motorStiffness, tuning.motorDamping];
    for (const joint of [shoulder, elbow]) {
      for (const axis of ANGULAR_AXES) joint.configureMotorPosition(axis, 0, stiffness, damping);
    }
  }

  /** The arm's muscle while reaching; while it has Grabbed a Character, as strong as the carry strength. */
  function reachingMuscle(tuning: Tuning): Muscle {
    const strength = grab?.target.kind === 'character' ? tuning.carryStrength : tuning.reachForce;
    return { stiffness: REACH_STIFFNESS, damping: REACH_DAMPING, maxForce: strength * parts.characterWeight };
  }

  function punchingMuscle(tuning: Tuning): Muscle {
    return { stiffness: PUNCH_STIFFNESS, damping: PUNCH_DAMPING, maxForce: tuning.punchStrength * parts.characterWeight };
  }

  /** Muscle force pulling the Hand toward a point, and back on the torso at the shoulder. */
  function pullHandTo(point: Vec3, shoulderAt: Vec3, muscle: Muscle, dt: number): void {
    const handAt = worldPoint(forearm, parts.handOnForearm);
    const relativeVelocity = sub(forearm.linvel(), torso.linvel());
    const acceleration = sub(scale(sub(point, handAt), muscle.stiffness), scale(relativeVelocity, muscle.damping));
    const force = clampLength(scale(acceleration, armMass), muscle.maxForce);
    forearm.applyImpulseAtPoint(scale(force, dt), handAt, true);
    torso.applyImpulseAtPoint(scale(force, -dt), shoulderAt, true);
  }

  /** Where a raised Hand reaches: up over its shoulder, a little in front. */
  function raisedPoint(): Vec3 {
    const shoulderAt = worldPoint(torso, parts.shoulderOnTorso);
    const forward = sub(worldPoint(torso, { x: 0, y: 0, z: 1 }), torso.translation());
    return add(add(shoulderAt, scale(forward, RAISED_FORWARD)), { x: 0, y: RAISED_UP, z: 0 });
  }

  /** Reaching: the Hand toward the Aim point, no further than arm's reach. */
  function reach(aimPoint: Vec3, tuning: Tuning, dt: number): void {
    const shoulderAt = worldPoint(torso, parts.shoulderOnTorso);
    pullHandTo(add(shoulderAt, clampLength(sub(aimPoint, shoulderAt), ARM_REACH)), shoulderAt, reachingMuscle(tuning), dt);
  }

  /** A Punch's first moment: the Hand up to the chamber, beside the chin. */
  function chamber(aimPoint: Vec3, tuning: Tuning, dt: number): void {
    const shoulderAt = worldPoint(torso, parts.shoulderOnTorso);
    const level = { x: aimPoint.x - shoulderAt.x, y: 0, z: aimPoint.z - shoulderAt.z };
    const levelLength = length(level);
    const forward = levelLength > 0 ? scale(level, CHAMBER_FORWARD / levelLength) : level;
    pullHandTo(add(add(shoulderAt, forward), { x: 0, y: CHAMBER_UP, z: 0 }), shoulderAt, punchingMuscle(tuning), dt);
  }

  /**
   * The collider handle of the other Character's head within Punch range that lies closest to
   * the line from the shoulder to the Aim point, inside the seek cone; undefined if there is none.
   */
  function headToStrike(aimPoint: Vec3): number | undefined {
    const shoulderAt = worldPoint(torso, parts.shoulderOnTorso);
    const toAim = sub(aimPoint, shoulderAt);
    const toAimLength = length(toAim);
    if (toAimLength === 0) return undefined;
    let best: { handle: number; angle: number } | undefined;
    world.intersectionsWithShape(shoulderAt, NO_ROTATION, seekArea, (collider) => {
      const what = grabTargets.get(collider);
      if (what?.kind !== 'character' || what.part !== 'head' || parts.isOwnCollider(collider)) return true;
      const toHead = sub(collider.translation(), shoulderAt);
      const toHeadLength = length(toHead);
      if (toHeadLength === 0 || toHeadLength > PUNCH_SEEK_RANGE) return true;
      const cos = (toHead.x * toAim.x + toHead.y * toAim.y + toHead.z * toAim.z) / (toHeadLength * toAimLength);
      const angle = Math.acos(Math.min(1, Math.max(-1, cos)));
      if (angle <= PUNCH_SEEK_CONE && (!best || angle < best.angle)) best = { handle: collider.handle, angle };
      return true;
    });
    return best?.handle;
  }

  /** Where the strike drives at: the head picked as it began, if that head is still there, else the Aim point. */
  function strikePoint(aimPoint: Vec3): Vec3 {
    if (!striking) {
      striking = true;
      struckHead = headToStrike(aimPoint);
    }
    const head = struckHead === undefined ? undefined : world.getCollider(struckHead);
    if (!head) return aimPoint;
    const { x, y, z } = head.translation();
    return { x, y, z };
  }

  /** The rest of a Punch: drive the Hand through the strike point, out to at least full reach. */
  function strike(aimPoint: Vec3, tuning: Tuning, dt: number): void {
    const shoulderAt = worldPoint(torso, parts.shoulderOnTorso);
    const toStrikePoint = sub(strikePoint(aimPoint), shoulderAt);
    const distance = length(toStrikePoint);
    if (distance === 0) return;
    const drivenTo = add(shoulderAt, scale(toStrikePoint, Math.max(ARM_REACH, distance + STRIKE_PAST) / distance));
    pullHandTo(drivenTo, shoulderAt, punchingMuscle(tuning), dt);
  }

  /** Start a Punch: chamber first, its strike (and head) still to come. */
  function startPunch(): void {
    punchLeft = PUNCH_TIME;
    striking = false;
    struckHead = undefined;
  }

  /** The nearest grabbable thing touching the Hand end of the forearm, if any. */
  function touching(): { collider: RAPIER.Collider; target: GrabTarget } | undefined {
    let nearest: { collider: RAPIER.Collider; target: GrabTarget; distance: number } | undefined;
    world.contactPairsWith(forearmCollider, (other) => {
      if (parts.isOwnCollider(other)) return;
      const target = grabTargets.get(other);
      if (!target) return;
      world.contactPair(forearmCollider, other, (manifold, flipped) => {
        for (let i = 0; i < manifold.numContacts(); i++) {
          const distance = manifold.contactDist(i);
          if (distance > TOUCH_DISTANCE || (nearest && distance >= nearest.distance)) continue;
          const onForearm = flipped ? manifold.localContactPoint2(i) : manifold.localContactPoint1(i);
          // Only the Hand end of the forearm grabs, not the elbow end.
          if (!onForearm || onForearm.y > 0) continue;
          nearest = { collider: other, target, distance };
        }
      });
    });
    return nearest;
  }

  /** Grab what the Hand touches, anchored right where the Hand is now. */
  function startGrab(collider: RAPIER.Collider, target: GrabTarget, tuning: Tuning): void {
    const other = collider.parent();
    if (!other) return;
    const anchorOnOther = localPoint(other, worldPoint(forearm, parts.handOnForearm));
    const data = RAPIER.JointData.generic(parts.handOnForearm, anchorOnOther, { x: 1, y: 0, z: 0 }, NO_LOCKED_AXES);
    const joint = createMotorisedJoint(world, data, forearm, other);
    const weight = parts.characterWeight;
    for (const axis of LINEAR_AXES) {
      joint.configureMotorModel(axis, RAPIER.MotorModel.ForceBased);
      joint.configureMotorPosition(axis, 0, GRAB_JOINT_STIFFNESS * weight, GRAB_JOINT_DAMPING * weight);
    }
    grab = { target, joint, other, anchorOnOther, pushedOff: false };
    applyGrabStrength(tuning);
  }

  /** Cap each axis of the Grab's joint at the Grab strength; pulled harder, it gives. */
  function applyGrabStrength(tuning: Tuning): void {
    if (!grab) return;
    for (const axis of LINEAR_AXES) grab.joint.setMotorMaxForce(axis, tuning.grabStrength * parts.characterWeight);
  }

  /** Whether the Grab's joint has been pulled out of shape: the Hand has slid off what it grabbed. */
  function slipped(current: Grab): boolean {
    const handAt = worldPoint(forearm, parts.handOnForearm);
    return length(sub(handAt, worldPoint(current.other, current.anchorOnOther))) > GRAB_SLIP_DISTANCE;
  }

  /** Released this tick: a tap starts a Punch; a Punch under way chambers, then strikes. */
  function driveReleased(aimPoint: Vec3, tuning: Tuning, dt: number): void {
    release();
    if (heldFor > 0 && heldFor <= TAP_TIME) startPunch();
    heldFor = 0;
    configureArm(tuning);
    if (punchLeft <= 0) {
      // Raised but not held: reach up there, but never Grab.
      if (raised && isFiniteVec(aimPoint)) reach(aimPoint, tuning, dt);
      return;
    }
    // Input is never trusted to be well-formed; a broken Aim point would poison the physics world.
    if (isFiniteVec(aimPoint)) {
      const chambering = PUNCH_TIME - punchLeft < PUNCH_CHAMBER_TIME;
      if (chambering) chamber(aimPoint, tuning, dt);
      else strike(aimPoint, tuning, dt);
    }
    punchLeft = Math.max(0, punchLeft - dt);
  }

  return {
    drive(isHeld, aimPoint, isRaised, tuning, dt) {
      if (ignoringUntilReleased && !isHeld) ignoringUntilReleased = false;
      held = isHeld && !ignoringUntilReleased;
      if (raiseIgnoredUntilReleased && !isRaised) raiseIgnoredUntilReleased = false;
      raised = isRaised && !raiseIgnoredUntilReleased;
      // Raised, the Hand reaches (and Punches) overhead rather than toward the Aim point.
      const handAim = raised ? raisedPoint() : aimPoint;
      if (!held) {
        reachingTo = undefined;
        driveReleased(handAim, tuning, dt);
        return;
      }
      // A new press ends any Punch still swinging.
      punchLeft = 0;
      heldFor += dt;
      // Held past the tap time, it is a reach: the Character can bend over to reach low for it.
      reachingTo = heldFor > TAP_TIME && isFiniteVec(handAim) ? handAim : undefined;
      configureArm(tuning);
      if (grab && slipped(grab)) {
        // Slipped off: reach on, but don't snatch the same spot back this tick.
        release();
      } else if (grab) {
        applyGrabStrength(tuning);
      } else if (heldFor > TAP_TIME) {
        // Within the tap time this press may yet be a Punch, which never Grabs.
        const touched = touching();
        if (touched) startGrab(touched.collider, touched.target, tuning);
      }
      if (isFiniteVec(handAim)) reach(handAim, tuning, dt);
    },

    reachingFor() {
      return reachingTo;
    },

    grabbingArena() {
      return grab?.target.kind === 'arena';
    },

    canPushOffArena() {
      return grab?.target.kind === 'arena' && !grab.pushedOff;
    },

    pushOffArena() {
      if (grab) grab.pushedOff = true;
    },

    letGo() {
      release();
      ignoringUntilReleased = true;
      raiseIgnoredUntilReleased = true;
      held = false;
      raised = false;
      reachingTo = undefined;
      heldFor = 0;
      punchLeft = 0;
    },

    releaseIfGrabbing(characterId) {
      if (grab?.target.kind === 'character' && grab.target.characterId === characterId) release();
    },

    snapshot() {
      if (grab) return { state: 'grabbing', grabbed: grab.target };
      if (held) return { state: 'reaching' };
      if (punchLeft > 0) return { state: 'punching' };
      return raised ? { state: 'reaching' } : { state: 'idle' };
    },
  };
}
