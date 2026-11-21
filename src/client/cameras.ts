import type { Vec3 } from '../sim';
import { orbitCameraPosition, type OrbitCameraPose } from './camera-input';

/** Where each camera is put for drawing: the Orbit camera's placement for its pose, and the Arena camera's fixed one. */

/** Where a camera sits and the point it looks at (m). */
export interface CameraPlacement {
  readonly position: Vec3;
  readonly lookAt: Vec3;
}

/** The Arena camera's fixed placement (m): up behind the Arena's -z edge, angled down over all of it. */
export const ARENA_CAMERA: CameraPlacement = { position: { x: 0, y: 18, z: -20 }, lookAt: { x: 0, y: 0, z: 1 } };

/** Which way a placed camera looks about world up (radians); 0 looks along +z. */
export function cameraYaw({ position, lookAt }: CameraPlacement): number {
  return Math.atan2(lookAt.x - position.x, lookAt.z - position.z);
}

/** Where the Orbit camera sits, and what it looks at, for its pose. */
export function orbitCameraPlacement(pose: OrbitCameraPose): CameraPlacement {
  return { position: orbitCameraPosition(pose), lookAt: pose.target };
}
