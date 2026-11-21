import type { BodyPose, Vec3 } from '../sim';
import type { OrbitCameraPose } from './camera-input';

/** Radians turned per pixel of mouse movement. */
const MOUSE_SENSITIVITY = 0.0025;
const MIN_PITCH = -1.2;
const MAX_PITCH = 1.0;
const STARTING_PITCH = -0.35;
const DISTANCE = 6;
/** The orbit target sits this far above the torso centre, about shoulder height. */
const TARGET_ABOVE_TORSO = 0.3;

export interface OrbitCamera {
  /** The camera's pose orbiting the given torso pose of the player's Character. */
  poseAround(torso: Pick<BodyPose, 'position'>): OrbitCameraPose;
  /** Switch the controller on or off; off, clicks don't lock the pointer (and it is let go). */
  setActive(active: boolean): void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The Orbit camera's controller: clicking `element` locks the pointer, and mouse
 * movement while locked turns the camera. Starts behind a Character facing +z.
 */
export function createOrbitCamera(element: HTMLElement, onLockChange: (locked: boolean) => void): OrbitCamera {
  let yaw = 0;
  let pitch = STARTING_PITCH;
  let active = true;

  element.addEventListener('click', () => {
    if (!active || document.pointerLockElement === element) return;
    // Browsers refuse a re-lock straight after the player pressed Escape; they can click again.
    Promise.resolve(element.requestPointerLock()).catch(() => {});
  });
  document.addEventListener('pointerlockchange', () => onLockChange(document.pointerLockElement === element));
  document.addEventListener('mousemove', (event) => {
    if (document.pointerLockElement !== element) return;
    // Mouse right turns right, which from looking along +z is toward -x: yaw decreases.
    yaw -= event.movementX * MOUSE_SENSITIVITY;
    pitch = clamp(pitch - event.movementY * MOUSE_SENSITIVITY, MIN_PITCH, MAX_PITCH);
  });

  return {
    poseAround(torso) {
      const { x, y, z } = torso.position;
      const target: Vec3 = { x, y: y + TARGET_ABOVE_TORSO, z };
      return { target, yaw, pitch, distance: DISTANCE };
    },

    setActive(isActive) {
      active = isActive;
      if (!active && document.pointerLockElement === element) document.exitPointerLock();
    },
  };
}
