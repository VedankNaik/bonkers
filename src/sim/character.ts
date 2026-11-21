import RAPIER from '@dimforge/rapier3d-compat';
import { bodyPose } from './body-pose';
import type { BodyPartName, BodyPartPose, BodyShape, CharacterId, CharacterSnapshot, Tuning, Vec3 } from './types';

/**
 * A Character's body (ADR 0001): jointed rigid bodies (capsules and a sphere),
 * with motorised joints pulling it toward the standing pose it is built in,
 * kept up by balance assist (pelvis spring + upright torques).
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

const JOINTS: readonly JointDef[] = [
  { parent: 'pelvis', child: 'torso', anchor: { x: 0, y: 1.08, z: 0 } },
  { parent: 'torso', child: 'head', anchor: { x: 0, y: 1.82, z: 0 } },
  { parent: 'torso', child: 'leftUpperArm', anchor: { x: ARM_X, y: 1.66, z: 0 } },
  { parent: 'leftUpperArm', child: 'leftForearm', anchor: { x: ARM_X, y: 1.22, z: 0 } },
  { parent: 'torso', child: 'rightUpperArm', anchor: { x: -ARM_X, y: 1.66, z: 0 } },
  { parent: 'rightUpperArm', child: 'rightForearm', anchor: { x: -ARM_X, y: 1.22, z: 0 } },
  { parent: 'pelvis', child: 'leftLeg', anchor: { x: LEG_X, y: 0.74, z: 0 } },
  { parent: 'pelvis', child: 'rightLeg', anchor: { x: -LEG_X, y: 0.74, z: 0 } },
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
const ANGULAR_AXES = [RAPIER.JointAxis.AngX, RAPIER.JointAxis.AngY, RAPIER.JointAxis.AngZ] as const;

export interface Character {
  /** Apply balance assist for one tick of dt seconds; call before the world steps. */
  applyBalance(tuning: Tuning, dt: number): void;
  /** Push motor stiffness and damping into every joint. */
  applyMotorTuning(tuning: Tuning): void;
  /** Pelvis centre: where the body is, for Ring-out and respawn spacing. */
  pelvisPosition(): Vec3;
  snapshot(): CharacterSnapshot;
  /** Remove every body (and with them, colliders and joints) from the world. */
  destroy(): void;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function createCharacter(world: RAPIER.World, id: CharacterId, feet: Vec3): Character {
  const bodies = new Map<BodyPartName, RAPIER.RigidBody>();
  const ownColliders = new Set<number>();

  for (const name of PART_NAMES) {
    const { shape, center } = PARTS[name];
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(feet.x + center.x, feet.y + SPAWN_LIFT + center.y, feet.z + center.z),
    );
    const desc =
      shape.kind === 'sphere' ? RAPIER.ColliderDesc.ball(shape.radius) : RAPIER.ColliderDesc.capsule(shape.halfHeight, shape.radius);
    const collider = world.createCollider(desc.setDensity(CHARACTER_DENSITY).setFriction(FRICTION), body);
    ownColliders.add(collider.handle);
    bodies.set(name, body);
  }

  const body = (name: BodyPartName): RAPIER.RigidBody => {
    const b = bodies.get(name);
    if (!b) throw new Error(`Character ${id} has no ${name}`);
    return b;
  };

  const joints = JOINTS.map(({ parent, child, anchor }) => {
    const data = RAPIER.JointData.spherical(sub(anchor, PARTS[parent].center), sub(anchor, PARTS[child].center));
    const { handle } = world.createImpulseJoint(data, body(parent), body(child), true);
    // rapier3d-compat 0.21 returns spherical joints untyped (as generic joints), so its
    // per-axis motor methods are missing; re-wrap the handle in the spherical joint class.
    const joint = new RAPIER.SphericalImpulseJoint(world.impulseJoints.raw, world.bodies, handle);
    // Adjacent parts overlap at the joint; non-adjacent parts are laid out apart.
    joint.setContactsEnabled(false);
    for (const axis of ANGULAR_AXES) joint.configureMotorModel(axis, RAPIER.MotorModel.AccelerationBased);
    return joint;
  });

  const pelvis = body('pelvis');
  const torso = body('torso');
  let totalMass = 0;
  for (const b of bodies.values()) totalMass += b.mass();

  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const notOwnCollider = (collider: RAPIER.Collider) => !ownColliders.has(collider.handle);

  /** Height of the ground under the pelvis, or undefined if it is out of the legs' reach. */
  function groundBelowPelvis(): number | undefined {
    const p = pelvis.translation();
    ray.origin = p;
    const maxDistance = STANDING_PELVIS_HEIGHT + GROUND_PROBE_MARGIN;
    const hit = world.castRay(ray, maxDistance, true, undefined, undefined, undefined, undefined, notOwnCollider);
    return hit ? p.y - hit.timeOfImpact : undefined;
  }

  /** Pelvis spring and ground drag; both need ground within the legs' reach. */
  function applyPelvisAssist(tuning: Tuning, dt: number): void {
    const ground = groundBelowPelvis();
    if (ground === undefined) return;
    const error = ground + STANDING_PELVIS_HEIGHT - pelvis.translation().y;
    const v = pelvis.linvel();
    // A spring toward standing height, scaled by the whole body's mass; the legs carry the rest.
    // Only ever pushes up, so it never glues the Character to the ground.
    const lift = Math.max(0, tuning.pelvisSpring * error - tuning.pelvisDamping * v.y);
    // With the spring taking weight off the feet, their friction alone lets the body skate.
    // (Velocity is absolute: there is no moving ground yet.)
    const drag = tuning.groundDrag;
    const impulse = totalMass * dt;
    pelvis.applyImpulse({ x: -drag * v.x * impulse, y: lift * impulse, z: -drag * v.z * impulse }, true);
  }

  /** Torque turning a body's local up axis toward world up, ignoring yaw. */
  function applyUprightTorque(target: RAPIER.RigidBody, tuning: Tuning, dt: number): void {
    const q = target.rotation();
    // Local +y rotated into world space.
    const up = {
      x: 2 * (q.x * q.y - q.w * q.z),
      y: 1 - 2 * (q.x * q.x + q.z * q.z),
      z: 2 * (q.y * q.z + q.w * q.x),
    };
    // Axis = up × worldUp, with length sin(tilt).
    const axis = { x: -up.z, y: 0, z: up.x };
    const sinTilt = Math.hypot(axis.x, axis.z);
    const tilt = Math.atan2(sinTilt, up.y);
    const scale = sinTilt > 1e-6 ? tilt / sinTilt : 1;
    const w = target.angvel();
    const inertia = target.principalInertia();
    const i = (inertia.x + inertia.z) / 2;
    const k = tuning.uprightTorque;
    const c = tuning.uprightDamping;
    target.applyTorqueImpulse(
      {
        x: i * (k * axis.x * scale - c * w.x) * dt,
        y: 0,
        z: i * (k * axis.z * scale - c * w.z) * dt,
      },
      true,
    );
  }

  return {
    applyBalance(tuning, dt) {
      applyPelvisAssist(tuning, dt);
      applyUprightTorque(torso, tuning, dt);
      applyUprightTorque(pelvis, tuning, dt);
    },

    applyMotorTuning(tuning) {
      for (const joint of joints) {
        for (const axis of ANGULAR_AXES) joint.configureMotorPosition(axis, 0, tuning.motorStiffness, tuning.motorDamping);
      }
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
      return { id, bodies: poses };
    },

    destroy() {
      for (const b of bodies.values()) world.removeRigidBody(b);
      bodies.clear();
    },
  };
}
