import { NO_INPUT, type InputCommand } from '../sim';

const RESPAWN_KEY = 'KeyR';

export interface PlayerInput {
  /** The input command for the next tick; call once per tick. */
  nextCommand(): InputCommand;
}

/**
 * Turns the keyboard into the player's per-tick input command. Only the respawn
 * request (R) exists so far; everything else is neutral, so the Character acts as a Dummy.
 */
export function createPlayerInput(target: Window): PlayerInput {
  let respawnHeld = false;
  // A tap shorter than one tick still reaches the sim as one tick of request.
  let respawnPressedSinceLastTick = false;

  target.addEventListener('keydown', (event) => {
    if (event.code !== RESPAWN_KEY) return;
    respawnHeld = true;
    respawnPressedSinceLastTick = true;
  });
  target.addEventListener('keyup', (event) => {
    if (event.code === RESPAWN_KEY) respawnHeld = false;
  });
  // Releasing keys while the window is unfocused never fires keyup.
  target.addEventListener('blur', () => {
    respawnHeld = false;
  });

  return {
    nextCommand() {
      const respawn = respawnHeld || respawnPressedSinceLastTick;
      respawnPressedSinceLastTick = false;
      return { ...NO_INPUT, respawn };
    },
  };
}
