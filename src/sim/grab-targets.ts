import type RAPIER from '@dimforge/rapier3d-compat';
import type { GrabTarget } from './types';

/**
 * Every collider a Hand may Grab, and what it is. Characters add their body parts when
 * built and remove them when destroyed; the Arena's pieces are added once.
 */
export interface GrabTargets {
  add(collider: RAPIER.Collider, target: GrabTarget): void;
  remove(collider: RAPIER.Collider): void;
  /** What this collider is, or undefined if Hands can't grab it. */
  get(collider: RAPIER.Collider): GrabTarget | undefined;
}

export function createGrabTargets(): GrabTargets {
  const byHandle = new Map<number, GrabTarget>();
  return {
    add(collider, target) {
      byHandle.set(collider.handle, target);
    },
    remove(collider) {
      byHandle.delete(collider.handle);
    },
    get(collider) {
      return byHandle.get(collider.handle);
    },
  };
}
