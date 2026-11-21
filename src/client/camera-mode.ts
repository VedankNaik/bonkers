/**
 * Which camera the player uses, the Orbit camera or the Arena camera: C toggles it, and the
 * choice is remembered per browser.
 */

import { isGameKeyPress } from './keys';

export type CameraMode = 'orbit' | 'arena';

const STORAGE_KEY = 'bonkers.cameraMode';

export interface CameraModeSwitch {
  readonly mode: CameraMode;
  /** Show a mode for now (Simulation mode's Arena camera), without remembering it or calling onChange. */
  show(mode: CameraMode): void;
  /** The mode last chosen with C (or remembered from an earlier visit). */
  readonly chosen: CameraMode;
}

/** The remembered mode, or the Orbit camera if none is remembered (or storage is unavailable). */
function rememberedMode(): CameraMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'arena' ? 'arena' : 'orbit';
  } catch {
    return 'orbit';
  }
}

function remember(mode: CameraMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Private windows and blocked storage can refuse; the mode just isn't remembered.
  }
}

/** Starts in the remembered mode; each press of C (unmodified, not typing in a field) switches and calls onChange. */
export function createCameraModeSwitch(target: Window, onChange: (mode: CameraMode) => void): CameraModeSwitch {
  let chosen = rememberedMode();
  let mode = chosen;
  target.addEventListener('keydown', (event) => {
    if (!isGameKeyPress(event, 'KeyC')) return;
    chosen = mode === 'orbit' ? 'arena' : 'orbit';
    mode = chosen;
    remember(chosen);
    onChange(mode);
  });
  return {
    get mode() {
      return mode;
    },
    get chosen() {
      return chosen;
    },
    show(next) {
      mode = next;
    },
  };
}
