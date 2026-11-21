// Helpers shared by the sim's tests. They drive the sim only through its public interface.
import { TICK_RATE, type BodyPartName, type HandSide, type InputsByCharacterId, type Simulation } from './index';

export const ONE_SECOND = TICK_RATE;

/** Head centre height when standing is about 2 m; well below that means fallen over. */
export const UPRIGHT_HEAD_HEIGHT = 1.7;

/** Step the given number of ticks with the same inputs each tick (none by default). */
export function stepFor(sim: Simulation, ticks: number, inputs: InputsByCharacterId = {}): void {
  for (let i = 0; i < ticks; i++) sim.step(inputs);
}

/** The current pose of one body part of a Character. */
export function partPose(sim: Simulation, characterId: string, part: BodyPartName) {
  const character = sim.snapshot().characters.find((c) => c.id === characterId);
  const pose = character?.bodies.find((b) => b.part === part);
  if (!pose) throw new Error(`no ${part} for ${characterId} in snapshot`);
  return pose;
}

/** Cosine of the torso's tilt from vertical: 1 is perfectly upright. */
export function torsoUprightness(sim: Simulation, characterId: string): number {
  const { x, z } = partPose(sim, characterId, 'torso').rotation;
  return 1 - 2 * (x * x + z * z);
}

/** Lowest head height and uprightness seen while stepping the given ticks with the given inputs. */
export function worstPostureOver(sim: Simulation, characterId: string, ticks: number, inputs: InputsByCharacterId = {}) {
  let lowestHead = Infinity;
  let leastUpright = Infinity;
  for (let i = 0; i < ticks; i++) {
    sim.step(inputs);
    lowestHead = Math.min(lowestHead, partPose(sim, characterId, 'head').position.y);
    leastUpright = Math.min(leastUpright, torsoUprightness(sim, characterId));
  }
  return { lowestHead, leastUpright };
}

/** What one of a Character's Hands is doing. */
export function handState(sim: Simulation, characterId: string, side: HandSide) {
  const character = sim.snapshot().characters.find((c) => c.id === characterId);
  if (!character) throw new Error(`no ${characterId} in snapshot`);
  return character.hands[side];
}
