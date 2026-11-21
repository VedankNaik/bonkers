import RAPIER from '@dimforge/rapier3d-compat';
import type { GrabTargets } from './grab-targets';
import { ANGULAR_AXES, createMotorisedJoint, LINEAR_AXES } from './joints';
import type { CharacterId, GrabTarget, HandSnapshot, Tuning, Vec3 } from './types';
import { add, clampLength, isFiniteVec, length, localPoint, scale, sub, worldPoint } from './vec';

/**
 * One Hand (GLOSSARY): the end of a Character's forearm. Held, the arm goes slack and a
 * muscle force pulls the Hand toward the Aim point, pushing back on the torso at the
 * shoulder. Touching a Character or the Arena while reaching, it Grabs: a temporary
 * physical joint that slips off if pulled harder than the Grab strength. Released, the
 * joint goes and the arm returns to the standing pose.
 *
 * Because the muscle force is internal (Hand and torso pushed equally and oppositely),
 * reaching never moves the Character by itself; pulling on something it has Grabbed does.
 * That is all a throw (swing, then let go) or a pull-up (Grab the lip, pull down) needs.
 */

/** How far the Hand reaches from the shoulder: about the arm's straightened length (m). */
const ARM_REACH = 0.85;
/** Stiffness of the muscle pulling the Hand toward where it reaches, for the arm's own mass (1/s^2). */
const REACH_STIFFNESS = 300;
/** Damping of the Hand's movement relative to the torso while reaching (1/s). */
const REACH_DAMPING = 30;
/** Joint damping left in a slack (reaching or grabbing) arm, so it doesn't flail (1/s). */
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
  /** The whole Character's weight (N): reach and Grab forces are multiples of it. */
  readonly characterWeight: number;
  readonly grabTargets: GrabTargets;
  /** The Character's own colliders, which its Hands never grab. */
  readonly isOwnCollider: (collider: RAPIER.Collider) => boolean;
}

export interface Hand {
  /** Reach, Grab or let go for one tick, for dt seconds; call before the world steps. */
  drive(held: boolean, aimPoint: Vec3, tuning: Tuning, dt: number): void;
  /** Whether the Character may push off the Arena this Hand has Grabbed: once per Grab. */
  canPushOffArena(): boolean;
  /** Use up this Grab's push off the Arena. */
  pushOffArena(): void;
  /** End this Hand's Grab if it has the given Character (e.g. before that Character is destroyed). */
  releaseIfGrabbing(characterId: CharacterId): void;
  snapshot(): HandSnapshot;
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
  let grab: Grab | undefined;

  function release(): void {
    if (!grab) return;
    world.removeImpulseJoint(grab.joint, true);
    grab = undefined;
  }

  /** Slack while in use, so the reach can move the arm; the standing pose otherwise. */
  function configureArm(tuning: Tuning): void {
    const [stiffness, damping] = held ? [0, SLACK_ARM_DAMPING] : [tuning.motorStiffness, tuning.motorDamping];
    for (const joint of [shoulder, elbow]) {
      for (const axis of ANGULAR_AXES) joint.configureMotorPosition(axis, 0, stiffness, damping);
    }
  }

  /** Muscle force pulling the Hand toward the Aim point (within arm's reach), and back on the torso. */
  function reach(aimPoint: Vec3, tuning: Tuning, dt: number): void {
    // Input is never trusted to be well-formed; a broken Aim point would poison the physics world.
    if (!isFiniteVec(aimPoint)) return;
    const shoulderAt = worldPoint(torso, parts.shoulderOnTorso);
    const reachPoint = add(shoulderAt, clampLength(sub(aimPoint, shoulderAt), ARM_REACH));
    const handAt = worldPoint(forearm, parts.handOnForearm);
    const relativeVelocity = sub(forearm.linvel(), torso.linvel());
    const acceleration = sub(scale(sub(reachPoint, handAt), REACH_STIFFNESS), scale(relativeVelocity, REACH_DAMPING));
    const force = clampLength(scale(acceleration, armMass), tuning.reachForce * parts.characterWeight);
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

  return {
    drive(isHeld, aimPoint, tuning, dt) {
      held = isHeld;
      configureArm(tuning);
      if (!held) {
        release();
        return;
      }
      if (grab && slipped(grab)) {
        // Slipped off: reach on, but don't snatch the same spot back this tick.
        release();
      } else if (grab) {
        applyGrabStrength(tuning);
      } else {
        const touched = touching();
        if (touched) startGrab(touched.collider, touched.target, tuning);
      }
      reach(aimPoint, tuning, dt);
    },

    canPushOffArena() {
      return grab?.target.kind === 'arena' && !grab.pushedOff;
    },

    pushOffArena() {
      if (grab) grab.pushedOff = true;
    },

    releaseIfGrabbing(characterId) {
      if (grab?.target.kind === 'character' && grab.target.characterId === characterId) release();
    },

    snapshot() {
      if (grab) return { state: 'grabbing', grabbed: grab.target };
      return held ? { state: 'reaching' } : { state: 'idle' };
    },
  };
}
