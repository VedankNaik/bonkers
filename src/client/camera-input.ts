import { NO_INPUT, type InputCommand, type Vec3 } from '../sim';

/**
 * Camera to input translation: a pure function from the camera and the player's
 * keyboard/mouse state to the input command the sim receives. The sim never knows
 * about cameras; movement and the Aim point leave here in world space.
 */

/** The Orbit camera's pose: it circles a point on the player's Character and looks at it. */
export interface OrbitCameraPose {
  /** The point the camera orbits and looks at; the screen-centre ray passes through it. */
  readonly target: Vec3;
  /** Turn about world up (radians); 0 looks along +z, PI/2 along +x. */
  readonly yaw: number;
  /** Tilt (radians); positive looks up. */
  readonly pitch: number;
  /** How far behind the target the camera sits. */
  readonly distance: number;
}

export type CameraView = { readonly mode: 'orbit'; readonly pose: OrbitCameraPose };

/** What the player is holding this tick, in camera terms. */
export interface Controls {
  readonly forward: boolean;
  readonly back: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly jump: boolean;
  readonly respawn: boolean;
  /** Mouse buttons: left holds the left Hand, right the right Hand. */
  readonly leftHand: boolean;
  readonly rightHand: boolean;
}

export const NO_CONTROLS: Controls = {
  forward: false,
  back: false,
  left: false,
  right: false,
  jump: false,
  respawn: false,
  leftHand: false,
  rightHand: false,
};

/** How far past the orbit target, along the screen-centre ray, the Aim point lies. */
const AIM_REACH = 1.5;
/** Shortest the Orbit camera gets when pulled in to stay above the floor. */
const MIN_CAMERA_DISTANCE = 1;
/** Lowest the Orbit camera goes, relative to its target (about the floor under a standing Character). */
const MIN_CAMERA_DROP = 1.4;

/** Unit vector the camera faces along: the screen-centre ray's direction. */
export function cameraForward(yaw: number, pitch: number): Vec3 {
  return { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
}

function pointAlong(origin: Vec3, direction: Vec3, distance: number): Vec3 {
  return { x: origin.x + direction.x * distance, y: origin.y + direction.y * distance, z: origin.z + direction.z * distance };
}

/**
 * Where the Orbit camera sits: behind its target on the screen-centre ray, pulled in when
 * looking up so it stays above the floor. Pulling in keeps the ray, and so the Aim point, unchanged.
 */
export function orbitCameraPosition({ target, yaw, pitch, distance }: OrbitCameraPose): Vec3 {
  const forward = cameraForward(yaw, pitch);
  const fitted = forward.y > 0 ? Math.max(MIN_CAMERA_DISTANCE, Math.min(distance, MIN_CAMERA_DROP / forward.y)) : distance;
  return pointAlong(target, forward, -fitted);
}

function axis(positive: boolean, negative: boolean): number {
  return (positive ? 1 : 0) - (negative ? 1 : 0);
}

/** WASD as a ground-plane direction relative to the camera's yaw, no longer than 1. */
function cameraRelativeMove(yaw: number, controls: Controls): Vec3 {
  const ahead = axis(controls.forward, controls.back);
  const across = axis(controls.right, controls.left);
  const length = Math.hypot(ahead, across);
  if (length === 0) return { x: 0, y: 0, z: 0 };
  // Forward is (sin yaw, 0, cos yaw); right is forward × up = (-cos yaw, 0, sin yaw).
  const x = (ahead * Math.sin(yaw) - across * Math.cos(yaw)) / length;
  const z = (ahead * Math.cos(yaw) + across * Math.sin(yaw)) / length;
  // Adding 0 turns -0 into 0.
  return { x: x + 0, y: 0, z: z + 0 };
}

/**
 * The input command for one tick. Orbit camera: WASD is relative to the camera's yaw, and
 * the Aim point lies on the screen-centre ray, a reach beyond the Character it orbits.
 */
export function inputCommandFor(camera: CameraView, controls: Controls): InputCommand {
  const { target, yaw, pitch } = camera.pose;
  return {
    ...NO_INPUT,
    move: cameraRelativeMove(yaw, controls),
    jump: controls.jump,
    respawn: controls.respawn,
    hands: { left: controls.leftHand, right: controls.rightHand },
    aimPoint: pointAlong(target, cameraForward(yaw, pitch), AIM_REACH),
  };
}
