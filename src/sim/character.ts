import RAPIER from '@dimforge/rapier3d-compat';
import { bodyPose } from './body-pose';
import type { GrabTargets } from './grab-targets';
import { createHand, type Hand } from './hand';
import { ANGULAR_AXES, createMotorisedJoint, limitAngles, type AngleRange } from './joints';
import type {
  BodyPartName,
  BodyPartPose,
  BodyShape,
  CharacterId,
  CharacterSnapshot,
  HandSide,
  InputCommand,
  Tuning,
  Vec3,
} from './types';
import { sub } from './vec';

/**
 * A Character's body (ADR 0001): jointed rigid bodies (capsules and a sphere),
 * with motorised joints pulling it toward the standing pose it is built in,
 * kept up by balance assist (pelvis spring + upright torques). Its two Hands
 * (see hand.ts) reach and Grab on their own.
 *
 * Built facing +z, so its left side is +x. All positions below are in the
 * standing pose, relative to the ground point between the feet.
 */

interface PartDef {
  readonly shape: BodyShape;
  readonly center: Vec3;
}

interface JointDef {
  readonly parent: BodyPartName;
  readonly child: BodyPartName;
  readonly anchor: Vec3;
  /** Always enforced, Stunned or not: only motors switch off. */
  readonly limits: JointLimits;
}

const ARM_X = 0.34;
const LEG_X = 0.13;

const PARTS: Readonly<Record<BodyPartName, PartDef>> = {
  pelvis: { shape: { kind: 'capsule', radius: 0.17, halfHeight: 0.05 }, center: { x: 0, y: 0.86, z: 0 } },
  torso: { shape: { kind: 'capsule', radius: 0.2, halfHeight: 0.2 }, center: { x: 0, y: 1.38, z: 0 } },
  head: { shape: { kind: 'sphere', radius: 0.17 }, center: { x: 0, y: 2.0, z: 0 } },
  leftUpperArm: { shape: { kind: 'capsule', radius: 0.08, halfHeight: 0.14 }, center: { x: ARM_X, y: 1.44, z: 0 } },
  leftForearm: { shape: { kind: 'capsule', radius: 0.07, halfHeight: 0.15 }, center: { x: ARM_X, y: 1.0, z: 0 } },
  rightUpperArm: { shape: { kind: 'capsule', radius: 0.08, halfHeight: 0.14 }, center: { x: -ARM_X, y: 1.44, z: 0 } },
  rightForearm: { shape: { kind: 'capsule', radius: 0.07, halfHeight: 0.15 }, center: { x: -ARM_X, y: 1.0, z: 0 } },
  leftLeg: { shape: { kind: 'capsule', radius: 0.1, halfHeight: 0.32 }, center: { x: LEG_X, y: 0.42, z: 0 } },
  rightLeg: { shape: { kind: 'capsule', radius: 0.1, halfHeight: 0.32 }, center: { x: -LEG_X, y: 0.42, z: 0 } },
};

const PART_NAMES = Object.keys(PARTS) as BodyPartName[];

const ARM_PARTS: Readonly<Record<HandSide, { readonly upperArm: BodyPartName; readonly forearm: BodyPartName }>> = {
  left: { upperArm: 'leftUpperArm', forearm: 'leftForearm' },
  right: { upperArm: 'rightUpperArm', forearm: 'rightForearm' },
};
const HAND_SIDES = Object.keys(ARM_PARTS) as HandSide[];

type JointLimits = Readonly<Record<'x' | 'y' | 'z', AngleRange>>;

/** A range in degrees. */
function degrees(min: number, max: number): AngleRange {
  return { min: (min * Math.PI) / 180, max: (max * Math.PI) / 180 };
}

/**
 * The right side's limits from the left side's: mirroring across the body's middle keeps
 * rotation about x (forward and back) and flips rotation about y and z.
 */
function mirrored({ x, y, z }: JointLimits): JointLimits {
  return { x, y: { min: -y.max, max: -y.min }, z: { min: -z.max, max: -z.min } };
}

/**
 * How far each joint turns from the standing pose, about the parent's axes (+x the Character's
 * left, +y up, +z forward). Loose cartoon ranges, about 20% wider than a person's, so nothing
 * bends the wrong way but the body stays floppy. Left side; the right side mirrors it.
 * Signs: about x, negative swings a hanging limb forward and positive tips the torso or head
 * forward; about z, positive swings a left limb out to the side.
 * Rapier measures each axis as a component of the joint's rotation, so ranges stay within ±180°.
 */
const LIMITS = {
  neck: { x: degrees(-70, 70), y: degrees(-80, 80), z: degrees(-45, 45) },
  spine: { x: degrees(-35, 100), y: degrees(-55, 55), z: degrees(-40, 40) },
  /** Arm raised forward overhead (raise-hands), back behind the body, out to the side. */
  shoulder: { x: degrees(-175, 65), y: degrees(-100, 100), z: degrees(-35, 175) },
  /**
   * Bends forward only, never past straight (the solver lets a hard hit push a little past a
   * limit, which gives the give a real elbow has); a little twist and almost no sideways give.
   */
  elbow: { x: degrees(-160, 0), y: degrees(-90, 90), z: degrees(-12, 12) },
  /** Leg kicks forward well past horizontal, back a little, out to the side. */
  hip: { x: degrees(-120, 45), y: degrees(-40, 40), z: degrees(-20, 60) },
} as const satisfies Record<string, JointLimits>;

const JOINTS: readonly JointDef[] = [
  { parent: 'pelvis', child: 'torso', anchor: { x: 0, y: 1.08, z: 0 }, limits: LIMITS.spine },
  { parent: 'torso', child: 'head', anchor: { x: 0, y: 1.82, z: 0 }, limits: LIMITS.neck },
  { parent: 'torso', child: 'leftUpperArm', anchor: { x: ARM_X, y: 1.66, z: 0 }, limits: LIMITS.shoulder },
  { parent: 'leftUpperArm', child: 'leftForearm', anchor: { x: ARM_X, y: 1.22, z: 0 }, limits: LIMITS.elbow },
  { parent: 'torso', child: 'rightUpperArm', anchor: { x: -ARM_X, y: 1.66, z: 0 }, limits: mirrored(LIMITS.shoulder) },
  { parent: 'rightUpperArm', child: 'rightForearm', anchor: { x: -ARM_X, y: 1.22, z: 0 }, limits: mirrored(LIMITS.elbow) },
  { parent: 'pelvis', child: 'leftLeg', anchor: { x: LEG_X, y: 0.74, z: 0 }, limits: LIMITS.hip },
  { parent: 'pelvis', child: 'rightLeg', anchor: { x: -LEG_X, y: 0.74, z: 0 }, limits: mirrored(LIMITS.hip) },
];

/** Pelvis centre height above the ground when standing. */
const STANDING_PELVIS_HEIGHT = PARTS.pelvis.center.y;
/** How far below standing height the pelvis spring still finds the ground. */
const GROUND_PROBE_MARGIN = 0.4;
/** Spawn slightly above the ground so the feet don't start in contact. */
const SPAWN_LIFT = 0.02;
/** Mass per volume of every Character body part (kg/m^3). */
export const CHARACTER_DENSITY = 400;
const FRICTION = 0.8;
/** How far above standing height the pelvis may be with the feet still on the ground (to jump or walk). */
const FEET_DOWN_MARGIN = 0.15;
/**
 * How much hard head impact fills the Stun meter from empty: the impulse above the Stun
 * threshold, per newton of the Character's weight (s).
 */
const STUN_METER_CAPACITY = 0.1;
/**
 * Bending over to reach low: a Hand reaching for a point lower than this above the ground (m)
 * starts the Character bending forward from the hips...
 */
const BEND_FROM_HEIGHT = 1.1;
/** ...and one reaching this low (m) bends it fully, its shoulders low enough for its Hands to reach the floor. */
const FULL_BEND_HEIGHT = 0.3;
/** How far forward a full bend tips the torso (radians). */
const FULL_BEND = 1.2;
/** Joint damping left in a Stunned Character's limp body, so it doesn't flail (1/s). */
const LIMP_DAMPING = 2;
/** An Aim point closer than this (m, horizontally) to the pelvis gives no direction to face. */
const FACE_AIM_MIN_DISTANCE = 0.2;
/** Movement inputs shorter than this count as standing still. */
const MOVE_DEADZONE = 0.05;

export interface Character {
  /** Apply balance assist and act on one tick's input, for dt seconds; call before the world steps. */
  drive(input: InputCommand, tuning: Tuning, dt: number): void;
  /**
   * Push motor stiffness and damping into every joint, except the hips' swing axis (which
   * stepping drives), the spine (which bending over drives) and the arms (which their Hands drive).
   */
  applyMotorTuning(tuning: Tuning): void;
  /** Handle of the head's collider, whose contact forces the simulation passes to feelHeadImpact. */
  readonly headCollider: number;
  /**
   * Feel a contact force (N) on the head from another collider over the last step of dt
   * seconds: a hard one, from anything but its own body, fills the Stun meter. A full meter
   * Stuns it: it lets go of everything and goes limp for the Stun duration.
   */
  feelHeadImpact(otherCollider: number, force: number, tuning: Tuning, dt: number): void;
  /** End any Grab either Hand has on the given Character (e.g. before that Character is destroyed). */
  releaseGrabsOn(characterId: CharacterId): void;
  /** Pelvis centre: where the body is, for Ring-out and respawn spacing. */
  pelvisPosition(): Vec3;
  snapshot(): CharacterSnapshot;
  /** Remove every body (and with them, colliders, joints and Grabs) from the world. */
  destroy(): void;
}

type LegName = 'leftLeg' | 'rightLeg';

function isLeg(part: BodyPartName): part is LegName {
  return part === 'leftLeg' || part === 'rightLeg';
}

function isForearm(part: BodyPartName): boolean {
  return HAND_SIDES.some((side) => ARM_PARTS[side].forearm === part);
}

function isArm(part: BodyPartName): boolean {
  return HAND_SIDES.some((side) => ARM_PARTS[side].upperArm === part || ARM_PARTS[side].forearm === part);
}

/** The movement input on the ground plane, no longer than 1: input is never trusted to be well-formed. */
function groundMove(move: Vec3): Vec3 {
  const length = Math.hypot(move.x, move.z);
  // NaN or infinite input would poison the physics world; treat it as standing still.
  if (!Number.isFinite(length)) return { x: 0, y: 0, z: 0 };
  const scale = length > 1 ? 1 / length : 1;
  return { x: move.x * scale, y: 0, z: move.z * scale };
}

/** Angle in (-PI, PI]. */
function wrapAngle(angle: number): number {
  return angle - 2 * Math.PI * Math.ceil((angle - Math.PI) / (2 * Math.PI));
}

/** Heading (rotation about world up) a body's local +z faces; 0 faces +z, PI/2 faces +x. */
function headingOf(part: RAPIER.RigidBody): number {
  const q = part.rotation();
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

export function createCharacter(world: RAPIER.World, id: CharacterId, feet: Vec3, grabTargets: GrabTargets): Character {
  const bodies = new Map<BodyPartName, RAPIER.RigidBody>();
  const colliders = new Map<BodyPartName, RAPIER.Collider>();
  const ownColliders = new Set<number>();

  for (const name of PART_NAMES) {
    const { shape, center } = PARTS[name];
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(feet.x + center.x, feet.y + SPAWN_LIFT + center.y, feet.z + center.z)
        // A Punching Hand can move further than its own width in one tick; don't let it pass through a head.
        .setCcdEnabled(isForearm(name)),
    );
    const desc =
      shape.kind === 'sphere' ? RAPIER.ColliderDesc.ball(shape.radius) : RAPIER.ColliderDesc.capsule(shape.halfHeight, shape.radius);
    // The head reports its contact forces, so hard impacts can fill the Stun meter.
    if (name === 'head') desc.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(0);
    const collider = world.createCollider(desc.setDensity(CHARACTER_DENSITY).setFriction(FRICTION), body);
    ownColliders.add(collider.handle);
    grabTargets.add(collider, { kind: 'character', characterId: id, part: name });
    bodies.set(name, body);
    colliders.set(name, collider);
  }

  const body = (name: BodyPartName): RAPIER.RigidBody => {
    const b = bodies.get(name);
    if (!b) throw new Error(`Character ${id} has no ${name}`);
    return b;
  };

  // Keyed by child part: each part has exactly one joint to its parent.
  const joints = new Map<BodyPartName, RAPIER.SphericalImpulseJoint>();
  for (const { parent, child, anchor, limits } of JOINTS) {
    const data = RAPIER.JointData.spherical(sub(anchor, PARTS[parent].center), sub(anchor, PARTS[child].center));
    const joint = createMotorisedJoint(world, data, body(parent), body(child));
    // Adjacent parts overlap at the joint; non-adjacent parts are laid out apart.
    joint.setContactsEnabled(false);
    for (const axis of ANGULAR_AXES) joint.configureMotorModel(axis, RAPIER.MotorModel.AccelerationBased);
    limitAngles(world, joint, limits);
    joints.set(child, joint);
  }
  const jointTo = (child: BodyPartName): RAPIER.SphericalImpulseJoint => {
    const joint = joints.get(child);
    if (!joint) throw new Error(`Character ${id} has no joint to its ${child}`);
    return joint;
  };

  const pelvis = body('pelvis');
  const torso = body('torso');
  let totalMass = 0;
  for (const b of bodies.values()) totalMass += b.mass();
  const weight = totalMass * Math.abs(world.gravity.y);

  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const isOwnCollider = (collider: RAPIER.Collider) => ownColliders.has(collider.handle);
  const notOwnCollider = (collider: RAPIER.Collider) => !isOwnCollider(collider);

  const createHandFor = (side: HandSide): Hand => {
    const { upperArm, forearm } = ARM_PARTS[side];
    const forearmCollider = colliders.get(forearm);
    const forearmShape = PARTS[forearm].shape;
    if (!forearmCollider || forearmShape.kind !== 'capsule') throw new Error(`Character ${id} has no ${forearm} capsule`);
    const shoulderAnchor = JOINTS.find((joint) => joint.child === upperArm)?.anchor;
    if (!shoulderAnchor) throw new Error(`Character ${id} has no shoulder for ${upperArm}`);
    return createHand({
      world,
      torso,
      upperArm: body(upperArm),
      forearm: body(forearm),
      forearmCollider,
      shoulder: jointTo(upperArm),
      elbow: jointTo(forearm),
      shoulderOnTorso: sub(shoulderAnchor, PARTS.torso.center),
      handOnForearm: { x: 0, y: -forearmShape.halfHeight, z: 0 },
      characterWeight: weight,
      grabTargets,
      isOwnCollider,
    });
  };
  const hands: Readonly<Record<HandSide, Hand>> = { left: createHandFor('left'), right: createHandFor('right') };

  /** The heading the Character turns to face: the Aim point when asked to, else the way it last moved. Built facing +z. */
  let heading = 0;
  /**
   * Whether last tick's input held jump; a jump happens only when the press is first made.
   * Starts held, so jump still held through a respawn doesn't launch the new body.
   */
  let jumpHeldLastTick = true;
  /** Where the legs are in their stepping cycle (radians); 0 is legs together. */
  let stridePhase = 0;
  /** Stun meter: 0 empty, 1 full. */
  let stunMeter = 0;
  /** How much longer the Stun lasts (s); 0 when not Stunned. */
  let stunLeft = 0;
  const headCollider = colliders.get('head')?.handle;
  if (headCollider === undefined) throw new Error(`Character ${id} has no head`);

  /** Height of the pelvis above the ground under it, or undefined if the ground is out of the legs' reach. */
  function pelvisHeight(): number | undefined {
    ray.origin = pelvis.translation();
    const maxDistance = STANDING_PELVIS_HEIGHT + GROUND_PROBE_MARGIN;
    const hit = world.castRay(ray, maxDistance, true, undefined, undefined, undefined, undefined, notOwnCollider);
    return hit?.timeOfImpact;
  }

  /** Whether the feet are on (or just above) the ground, with the pelvis at this height above it. */
  function feetDownAt(height: number): boolean {
    return height <= STANDING_PELVIS_HEIGHT + FEET_DOWN_MARGIN;
  }

  /**
   * Pelvis spring, ground drag and movement. The spring needs ground within the legs' reach;
   * drag and movement stand in for the feet's friction, so they also need the feet on the ground.
   * A Character lifted or thrown clear of the ground keeps its momentum.
   */
  function applyPelvisAssist(move: Vec3, tuning: Tuning, dt: number): void {
    const height = pelvisHeight();
    if (height === undefined) return;
    const error = STANDING_PELVIS_HEIGHT - height;
    const v = pelvis.linvel();
    // A spring toward standing height, scaled by the whole body's mass; the legs carry the rest.
    // Only ever pushes up, so it never glues the Character to the ground.
    const lift = Math.max(0, tuning.pelvisSpring * error - tuning.pelvisDamping * v.y);
    // With the spring taking weight off the feet, their friction alone lets the body skate.
    // (Velocity is absolute: there is no moving ground yet.) Movement pushes against the drag.
    const drag = tuning.groundDrag;
    const push = tuning.moveForce;
    const impulse = totalMass * dt;
    pelvis.applyImpulse({ x: 0, y: lift * impulse, z: 0 }, true);
    if (!feetDownAt(height)) return;
    // Horizontal forces act on pelvis and torso alike, so starting, stopping and turning
    // don't leave the upper body lagging behind and pitch the Character over.
    const half = impulse / 2;
    const horizontal = { x: (push * move.x - drag * v.x) * half, y: 0, z: (push * move.z - drag * v.z) * half };
    pelvis.applyImpulse(horizontal, true);
    torso.applyImpulse(horizontal, true);
  }

  /**
   * Torque turning a body's local up axis toward `targetUp` (world up unless bending over),
   * ignoring yaw.
   */
  function applyUprightTorque(part: RAPIER.RigidBody, tuning: Tuning, dt: number, targetUp: Vec3 = { x: 0, y: 1, z: 0 }): void {
    const q = part.rotation();
    // Local +y rotated into world space.
    const up = {
      x: 2 * (q.x * q.y - q.w * q.z),
      y: 1 - 2 * (q.x * q.x + q.z * q.z),
      z: 2 * (q.y * q.z + q.w * q.x),
    };
    // Axis = up × targetUp, with length sin(tilt); only its horizontal part, so yaw is left alone.
    const axis = { x: up.y * targetUp.z - up.z * targetUp.y, y: 0, z: up.x * targetUp.y - up.y * targetUp.x };
    const sinTilt = Math.hypot(axis.x, axis.z);
    const tilt = Math.atan2(sinTilt, up.x * targetUp.x + up.y * targetUp.y + up.z * targetUp.z);
    const scale = sinTilt > 1e-6 ? tilt / sinTilt : 1;
    const w = part.angvel();
    const inertia = part.principalInertia();
    const i = (inertia.x + inertia.z) / 2;
    const k = tuning.uprightTorque;
    const c = tuning.uprightDamping;
    part.applyTorqueImpulse(
      {
        x: i * (k * axis.x * scale - c * w.x) * dt,
        y: 0,
        z: i * (k * axis.z * scale - c * w.z) * dt,
      },
      true,
    );
  }

  /** Torque turning a body about world up toward the Character's heading. */
  function applyTurnTorque(part: RAPIER.RigidBody, tuning: Tuning, dt: number): void {
    const error = wrapAngle(heading - headingOf(part));
    const i = part.principalInertia().y;
    const wy = part.angvel().y;
    part.applyTorqueImpulse({ x: 0, y: i * (tuning.turnTorque * error - tuning.turnDamping * wy) * dt, z: 0 }, true);
  }

  /**
   * Procedural stepping: while moving, the hips are driven to swing the legs in opposite
   * phase; standing still, they return to vertical. The legs stay physical bodies, so
   * they still catch on the ground and stumble.
   */
  function driveLegs(speed: number, tuning: Tuning, dt: number): void {
    const moving = speed > MOVE_DEADZONE;
    stridePhase = moving ? (stridePhase + 2 * Math.PI * tuning.stepFrequency * dt) % (2 * Math.PI) : 0;
    const swing = moving ? speed * tuning.stepAngle * Math.sin(stridePhase) : 0;
    const { stepStiffness: k, stepDamping: c } = tuning;
    jointTo('leftLeg').configureMotorPosition(RAPIER.JointAxis.AngX, swing, k, c);
    jointTo('rightLeg').configureMotorPosition(RAPIER.JointAxis.AngX, -swing, k, c);
  }

  /**
   * On a fresh jump press, launch the whole body upward: off the ground, or else off the
   * Arena a Hand has Grabbed, once per Grab (hanging from the ledge, a pull-up, a jump and a
   * let go at its peak climbs back on: parent spec story 5, "recover from ledges").
   */
  function jump(pressed: boolean, tuning: Tuning): void {
    const fresh = pressed && !jumpHeldLastTick;
    jumpHeldLastTick = pressed;
    if (!fresh) return;
    const height = pelvisHeight();
    if (height === undefined || !feetDownAt(height)) {
      const pushers = HAND_SIDES.filter((side) => hands[side].canPushOffArena());
      if (pushers.length === 0) return;
      for (const side of pushers) hands[side].pushOffArena();
    }
    for (const b of bodies.values()) b.applyImpulse({ x: 0, y: b.mass() * tuning.jumpSpeed, z: 0 }, true);
  }

  /**
   * The heading from the pelvis toward a point, or undefined if the point is malformed or
   * right on top of the Character (no direction to face).
   */
  function headingToward(point: Vec3): number | undefined {
    const p = pelvis.translation();
    const dx = point.x - p.x;
    const dz = point.z - p.z;
    const distance = Math.hypot(dx, dz);
    if (!Number.isFinite(distance) || distance < FACE_AIM_MIN_DISTANCE) return undefined;
    return Math.atan2(dx, dz);
  }

  /**
   * How far to bend over (radians): enough for the lowest point a Hand is reaching for, measured
   * from the ground under the pelvis; upright if no Hand reaches low. It bends the way it turns to
   * face, which while reaching is the Aim point (both cameras, and NPCs, face it): bending straight
   * at the point instead, before the body has turned to it, twists the reach onto an arm.
   */
  function bendFor(): number {
    const height = pelvisHeight();
    if (height === undefined) return 0;
    const ground = pelvis.translation().y - height;
    let bend = 0;
    for (const side of HAND_SIDES) {
      const point = hands[side].reachingFor();
      if (!point) continue;
      const low = (BEND_FROM_HEIGHT - (point.y - ground)) / (BEND_FROM_HEIGHT - FULL_BEND_HEIGHT);
      bend = Math.max(bend, FULL_BEND * Math.min(1, Math.max(0, low)));
    }
    return bend;
  }

  /**
   * Bend the spine forward by `angle` radians, holding its other axes straight. Its forward is the
   * pelvis's, which turns toward the heading; the torso's upright target leans it the same way.
   */
  function bendSpine(angle: number, tuning: Tuning): void {
    const spine = jointTo('torso');
    for (const axis of ANGULAR_AXES) {
      spine.configureMotorPosition(axis, axis === RAPIER.JointAxis.AngX ? angle : 0, tuning.motorStiffness, tuning.motorDamping);
    }
  }

  /** Balance assist, stepping, jumping, turning and the Hands, for one tick of input. */
  function driveBody(input: InputCommand, tuning: Tuning, dt: number): void {
    const move = groundMove(input.move);
    const speed = Math.hypot(move.x, move.z);
    // Hanging on to the Arena, the Character doesn't twist round to the Aim point.
    const hangingOn = HAND_SIDES.some((side) => hands[side].grabbingArena());
    const towardAim = input.faceAimPoint && !hangingOn ? headingToward(input.aimPoint) : undefined;
    if (towardAim !== undefined) heading = towardAim;
    else if (speed > MOVE_DEADZONE) heading = Math.atan2(move.x, move.z);
    driveLegs(speed, tuning, dt);
    applyPelvisAssist(move, tuning, dt);
    jump(input.jump, tuning);
    applyTurnTorque(pelvis, tuning, dt);
    applyTurnTorque(torso, tuning, dt);
    // Reaching low, the torso bends over from the hips the way it faces; the pelvis stays upright.
    const bend = bendFor();
    bendSpine(bend, tuning);
    const torsoUp = { x: Math.sin(bend) * Math.sin(heading), y: Math.cos(bend), z: Math.sin(bend) * Math.cos(heading) };
    applyUprightTorque(torso, tuning, dt, torsoUp);
    applyUprightTorque(pelvis, tuning, dt);
    for (const side of HAND_SIDES) hands[side].drive(input.hands[side], input.aimPoint, input.raiseHands, tuning, dt);
  }

  /**
   * Motor stiffness and damping for every joint but the hips' swing axis (stepping's), the spine
   * (bending's) and the arms (the Hands'), which are driven each tick.
   */
  function setJointMotors(tuning: Tuning): void {
    for (const [part, joint] of joints) {
      for (const axis of ANGULAR_AXES) {
        if (isArm(part) || part === 'torso' || (isLeg(part) && axis === RAPIER.JointAxis.AngX)) continue;
        joint.configureMotorPosition(axis, 0, tuning.motorStiffness, tuning.motorDamping);
      }
    }
  }

  /**
   * Stunned (ADR 0001): every joint motor off and nothing driven, so no balance assist either;
   * the body goes limp and the Hands let go. Jump, Hand buttons and raise-hands still held when
   * it recovers must be pressed afresh to act.
   */
  function goLimp(): void {
    for (const side of HAND_SIDES) hands[side].letGo();
    for (const joint of joints.values()) {
      for (const axis of ANGULAR_AXES) joint.configureMotorPosition(axis, 0, 0, LIMP_DAMPING);
    }
    jumpHeldLastTick = true;
  }

  return {
    headCollider,

    drive(input, tuning, dt) {
      if (stunLeft > 0) {
        stunLeft = Math.max(0, stunLeft - dt);
        // Limp: no balance assist, no stepping, no input.
        if (stunLeft > 0) return;
        // Recovered: motors and balance assist back on, so it stands back up.
        stunMeter = 0;
        setJointMotors(tuning);
      }
      stunMeter = Math.max(0, stunMeter - tuning.stunDrain * dt);
      driveBody(input, tuning, dt);
    },

    applyMotorTuning(tuning) {
      // A Stunned Character stays limp; it takes the current Tuning when it recovers.
      if (stunLeft === 0) setJointMotors(tuning);
    },

    feelHeadImpact(otherCollider, force, tuning, dt) {
      if (stunLeft > 0 || ownColliders.has(otherCollider)) return;
      const excess = force - tuning.stunThreshold * weight;
      if (excess <= 0) return;
      stunMeter = Math.min(1, stunMeter + (excess * dt) / (weight * STUN_METER_CAPACITY));
      if (stunMeter < 1) return;
      stunLeft = tuning.stunDuration;
      goLimp();
    },

    releaseGrabsOn(characterId) {
      for (const side of HAND_SIDES) hands[side].releaseIfGrabbing(characterId);
    },

    pelvisPosition() {
      const { x, y, z } = pelvis.translation();
      return { x, y, z };
    },

    snapshot() {
      const poses: BodyPartPose[] = PART_NAMES.map((part) => ({
        ...bodyPose(`${id}/${part}`, PARTS[part].shape, body(part)),
        part,
      }));
      return {
        id,
        bodies: poses,
        hands: { left: hands.left.snapshot(), right: hands.right.snapshot() },
        stunMeter,
        stunned: stunLeft > 0,
      };
    },

    destroy() {
      for (const collider of colliders.values()) grabTargets.remove(collider);
      for (const b of bodies.values()) world.removeRigidBody(b);
      bodies.clear();
      colliders.clear();
    },
  };
}
