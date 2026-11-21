/**
 * Which camera the player uses, the Orbit camera or the Arena camera: C toggles it, and the
 * choice is remembered per browser.
 */

export type CameraMode = 'orbit' | 'arena';

const STORAGE_KEY = 'bonkers.cameraMode';

export interface CameraModeSwitch {
  readonly mode: CameraMode;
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

/** Whether a key press landed in something the player types into (a tuning panel field, say). */
function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable);
}

/** Starts in the remembered mode; each press of C (unmodified, not typing in a field) switches and calls onChange. */
export function createCameraModeSwitch(target: Window, onChange: (mode: CameraMode) => void): CameraModeSwitch {
  let mode = rememberedMode();
  target.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyC' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || isEditable(event.target)) return;
    mode = mode === 'orbit' ? 'arena' : 'orbit';
    remember(mode);
    onChange(mode);
  });
  return {
    get mode() {
      return mode;
    },
  };
}
