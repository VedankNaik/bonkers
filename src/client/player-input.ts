import { NO_CONTROLS, type Controls } from './camera-input';
import { isEditable } from './keys';

type ControlName = keyof Controls;

const KEY_BINDINGS: Readonly<Record<string, ControlName>> = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  Space: 'jump',
  KeyR: 'respawn',
  ShiftLeft: 'raiseHands',
  ShiftRight: 'raiseHands',
};

/** MouseEvent.button: 0 is the main (left) button, 2 the secondary (right). */
const MOUSE_BINDINGS: Readonly<Record<number, ControlName>> = {
  0: 'leftHand',
  2: 'rightHand',
};

export interface PlayerInput {
  /** What the player is holding for the next tick; call once per tick. */
  nextControls(): Controls;
}

/**
 * Turns the keyboard and mouse into the player's per-tick controls (WASD, Space to jump,
 * R to respawn, Shift to raise the Hands; left and right mouse buttons, pressed on `canvas`,
 * hold the left and right Hands).
 * `handsActive` says whether a press on the canvas is aimed play; when it isn't (e.g. the click
 * that locks the pointer for the Orbit camera), the press moves no Hand.
 */
export function createPlayerInput(target: Window, canvas: HTMLElement, handsActive: () => boolean): PlayerInput {
  const held = new Set<ControlName>();
  // A tap shorter than one tick still reaches the sim as one tick of the control.
  const pressedSinceLastTick = new Set<ControlName>();
  const press = (control: ControlName) => {
    held.add(control);
    pressedSinceLastTick.add(control);
  };

  target.addEventListener('keydown', (event) => {
    const control = KEY_BINDINGS[event.code];
    // Typing into a tuning panel field is not playing.
    if (control === undefined || isEditable(event.target)) return;
    // Space would otherwise press whatever button has focus (e.g. in the tuning panel).
    event.preventDefault();
    press(control);
  });
  target.addEventListener('keyup', (event) => {
    const control = KEY_BINDINGS[event.code];
    if (control !== undefined) held.delete(control);
  });
  // Presses start on the game's canvas (not the tuning panel); releases count anywhere.
  canvas.addEventListener('mousedown', (event) => {
    const control = MOUSE_BINDINGS[event.button];
    if (control !== undefined && handsActive()) press(control);
  });
  target.addEventListener('mouseup', (event) => {
    const control = MOUSE_BINDINGS[event.button];
    if (control !== undefined) held.delete(control);
  });
  // The right button holds a Hand, so it must not open the context menu.
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  // Releasing keys or buttons while the window is unfocused never fires keyup or mouseup.
  target.addEventListener('blur', () => held.clear());

  return {
    nextControls() {
      const controls: { -readonly [K in ControlName]: boolean } = { ...NO_CONTROLS };
      for (const name of Object.keys(controls) as ControlName[]) {
        controls[name] = held.has(name) || pressedSinceLastTick.has(name);
      }
      pressedSinceLastTick.clear();
      return controls;
    },
  };
}
