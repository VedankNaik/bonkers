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
 * Tapped (released within the tap time), it Punches instead: for a moment a much stronger
 * muscle swings the Hand out to full reach toward the Aim point. A Punch never Grabs.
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
/** How long a Punch swings for after the tap (s). */
const PUNCH_TIME = 0.25;
/** Stiffness of the muscle swinging a Punch out to full reach, for the arm's own mass (1/s^2). */
const PUNCH_STIFFNESS = 1200;
/** Damping of the Hand's movement relative to the torso while Punching (1/s). */
const PUNCH_DAMPING = 20;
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
  readonly grabTargets: GrabTargets;
  /** The Character's own colliders, which its Hands never grab. */
  readonly isOwnCollider: (collider: RAPIER.Collider) => boolean;
}

export interface Hand {
  /** Reach, Grab, Punch or let go for one tick, for dt seconds; call before the world steps. */
  drive(held: boolean, aimPoint: Vec3, tuning: Tuning, dt: number): void;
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

/** How the arm's muscle drives the Hand toward the Aim point. */
interface Muscle {
  /** 1/s^2, for the arm's own mass. */
  readonly stiffness: number;
  /** 1/s, of the Hand's movement relative to the torso. */
  readonly damping: number;
  /** Strongest force it pulls with (N). */
  readonly maxForce: number;
  /** Whether it drives the Hand out to full reach even when the Aim point is nearer. */
  readonly fullReach: boolean;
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
  let held = false;
  /** How long the button has been held this press (s); 0 while released. */
  let heldFor = 0;
  /** How much longer the current Punch swings for (s); 0 when not Punching. */
  let punchLeft = 0;
  /** After letting go of everything, a button still held counts for nothing until it is released. */
  let ignoringUntilReleased = false;
  let grab: Grab | undefined;

  function release(): void {
    if (!grab) return;
    world.removeImpulseJoint(grab.joint, true);
    grab = undefined;
  }

  /** Slack while in use, so the muscle can move the arm; the standing pose otherwise. */
  function configureArm(tuning: Tuning): void {
    const inUse = held || punchLeft > 0;
    const [stiffness, damping] = inUse ? [0, SLACK_ARM_DAMPING] : [tuning.motorStiffness, tuning.motorDamping];
    for (const joint of [shoulder, elbow]) {
      for (const axis of ANGULAR_AXES) joint.configureMotorPosition(axis, 0, stiffness, damping);
    }
  }

  function reachingMuscle(tuning: Tuning): Muscle {
    const maxForce = tuning.reachForce * parts.characterWeight;
    return { stiffness: REACH_STIFFNESS, damping: REACH_DAMPING, maxForce, fullReach: false };
  }

  function punchingMuscle(tuning: Tuning): Muscle {
    const maxForce = tuning.punchStrength * parts.characterWeight;
    return { stiffness: PUNCH_STIFFNESS, damping: PUNCH_DAMPING, maxForce, fullReach: true };
  }

  /** Muscle force pulling the Hand toward the Aim point (within arm's reach), and back on the torso. */
  function pull(aimPoint: Vec3, muscle: Muscle, dt: number): void {
    // Input is never trusted to be well-formed; a broken Aim point would poison the physics world.
    if (!isFiniteVec(aimPoint)) return;
    const shoulderAt = worldPoint(torso, parts.shoulderOnTorso);
    const toAim = sub(aimPoint, shoulderAt);
    const toAimLength = length(toAim);
    const reachOffset = muscle.fullReach && toAimLength > 0 ? scale(toAim, ARM_REACH / toAimLength) : clampLength(toAim, ARM_REACH);
    const handAt = worldPoint(forearm, parts.handOnForearm);
    const relativeVelocity = sub(forearm.linvel(), torso.linvel());
    const acceleration = sub(scale(sub(add(shoulderAt, reachOffset), handAt), muscle.stiffness), scale(relativeVelocity, muscle.damping));
    const force = clampLength(scale(acceleration, armMass), muscle.maxForce);
    forearm.applyImpulseAtPoint(scale(force, dt), handAt, true);
    torso.applyImpulseAtPoint(scale(force, -dt), shoulderAt, true);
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

  /** Released this tick: a tap starts a Punch; a Punch already under way swings on. */
  function driveReleased(aimPoint: Vec3, tuning: Tuning, dt: number): void {
    release();
    if (heldFor > 0 && heldFor <= TAP_TIME) punchLeft = PUNCH_TIME;
    heldFor = 0;
    configureArm(tuning);
    if (punchLeft <= 0) return;
    pull(aimPoint, punchingMuscle(tuning), dt);
    punchLeft = Math.max(0, punchLeft - dt);
  }

  return {
    drive(isHeld, aimPoint, tuning, dt) {
      if (ignoringUntilReleased && !isHeld) ignoringUntilReleased = false;
      held = isHeld && !ignoringUntilReleased;
      if (!held) {
        driveReleased(aimPoint, tuning, dt);
        return;
      }
      // A new press ends any Punch still swinging.
      punchLeft = 0;
      heldFor += dt;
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
      pull(aimPoint, reachingMuscle(tuning), dt);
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
      held = false;
      heldFor = 0;
      punchLeft = 0;
    },

    releaseIfGrabbing(characterId) {
      if (grab?.target.kind === 'character' && grab.target.characterId === characterId) release();
    },

    snapshot() {
      if (grab) return { state: 'grabbing', grabbed: grab.target };
      if (held) return { state: 'reaching' };
      return punchLeft > 0 ? { state: 'punching' } : { state: 'idle' };
    },
  };
}
