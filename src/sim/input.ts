import type { InputCommand } from './types';

/** An input command asking for nothing: a Character given it behaves as a Dummy. */
export const NO_INPUT: InputCommand = {
  move: { x: 0, y: 0, z: 0 },
  jump: false,
  hands: { left: false, right: false },
  aimPoint: { x: 0, y: 0, z: 0 },
  faceAimPoint: false,
  raiseHands: false,
  respawn: false,
};
