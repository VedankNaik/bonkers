import { NO_CONTROLS, type Controls } from './camera-input';

type ControlName = keyof Controls;

const KEY_BINDINGS: Readonly<Record<string, ControlName>> = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  Space: 'jump',
  KeyR: 'respawn',
};

export interface PlayerInput {
  /** What the player is holding for the next tick; call once per tick. */
  nextControls(): Controls;
}

/** Turns the keyboard into the player's per-tick controls (WASD, Space to jump, R to respawn). */
export function createPlayerInput(target: Window): PlayerInput {
  const held = new Set<ControlName>();
  // A tap shorter than one tick still reaches the sim as one tick of the control.
  const pressedSinceLastTick = new Set<ControlName>();

  target.addEventListener('keydown', (event) => {
    const control = KEY_BINDINGS[event.code];
    // Typing into a tuning panel field is not playing.
    if (control === undefined || event.target instanceof HTMLInputElement) return;
    // Space would otherwise press whatever button has focus (e.g. in the tuning panel).
    event.preventDefault();
    held.add(control);
    pressedSinceLastTick.add(control);
  });
  target.addEventListener('keyup', (event) => {
    const control = KEY_BINDINGS[event.code];
    if (control !== undefined) held.delete(control);
  });
  // Releasing keys while the window is unfocused never fires keyup.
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
