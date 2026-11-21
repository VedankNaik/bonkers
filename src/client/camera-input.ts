import { NO_INPUT, type InputCommand, type Vec3 } from '../sim';
import { aimPointUnder, pointAlong, type AimWorld, type Ray } from './aim-ray';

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

/**
 * The Arena camera: fixed, angled over the whole Arena. The Aim point is where the ray under
 * the cursor meets the world.
 */
export interface ArenaCameraView {
  readonly mode: 'arena';
  /** Which way the camera looks about world up (radians), for camera-relative movement; 0 looks along +z. */
  readonly yaw: number;
  /** The ray from the camera through the cursor, or undefined before the cursor has been over the view. */
  readonly cursorRay: Ray | undefined;
  /** What the cursor ray can land on. */
  readonly world: AimWorld;
}

/** The Orbit camera, with what its screen-centre ray can land on. */
export interface OrbitCameraView {
  readonly mode: 'orbit';
  readonly pose: OrbitCameraPose;
  readonly world: AimWorld;
}

export type CameraView = OrbitCameraView | ArenaCameraView;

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
  /** Shift: raise the Hands overhead (Arena camera). */
  readonly raiseHands: boolean;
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
  raiseHands: false,
};

/** Shortest the Orbit camera gets when pulled in to stay above the floor. */
const MIN_CAMERA_DISTANCE = 1;
/** Lowest the Orbit camera goes, relative to its target (about the floor under a standing Character). */
const MIN_CAMERA_DROP = 1.4;

/** Unit vector the camera faces along: the screen-centre ray's direction. */
export function cameraForward(yaw: number, pitch: number): Vec3 {
  return { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
}

/**
 * Where the Orbit camera sits: behind its target on the screen-centre ray, pulled in when
 * looking up so it stays above the floor. Pulling in keeps the ray, and so the Aim point, unchanged.
 */
export function orbitCameraPosition({ target, yaw, pitch, distance }: OrbitCameraPose): Vec3 {
  const forward = cameraForward(yaw, pitch);
  const fitted = forward.y > 0 ? Math.max(MIN_CAMERA_DISTANCE, Math.min(distance, MIN_CAMERA_DROP / forward.y)) : distance;
  return pointAlong({ origin: target, direction: forward }, -fitted);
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
 * The input command for one tick. WASD is relative to the camera's yaw in either camera, and
 * the Character faces its Aim point.
 * - Orbit camera: the Aim point is where the screen-centre ray (the crosshair) meets the world
 *   beyond the Character it orbits: things between the camera and the Character don't count.
 * - Arena camera: the Aim point is where the cursor ray meets the world; Shift raises the Hands.
 */
export function inputCommandFor(camera: CameraView, controls: Controls): InputCommand {
  const yaw = camera.mode === 'orbit' ? camera.pose.yaw : camera.yaw;
  const command: InputCommand = {
    ...NO_INPUT,
    move: cameraRelativeMove(yaw, controls),
    jump: controls.jump,
    respawn: controls.respawn,
    hands: { left: controls.leftHand, right: controls.rightHand },
  };
  if (camera.mode === 'orbit') {
    const { target, pitch } = camera.pose;
    const aimPoint = aimPointUnder({ origin: target, direction: cameraForward(yaw, pitch) }, camera.world);
    return { ...command, aimPoint, faceAimPoint: true };
  }
  // Before the cursor has been over the view there is nothing to aim at or face; the Character faces the way it moves.
  if (!camera.cursorRay) return { ...command, raiseHands: controls.raiseHands };
  return { ...command, aimPoint: aimPointUnder(camera.cursorRay, camera.world), faceAimPoint: true, raiseHands: controls.raiseHands };
}
