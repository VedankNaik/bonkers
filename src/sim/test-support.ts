// Helpers shared by the sim's tests. They drive the sim only through its public interface.
import { TICK_RATE, type BodyPartName, type Simulation } from './index';

export const ONE_SECOND = TICK_RATE;

/** Step the given number of ticks with no input. */
export function stepFor(sim: Simulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.step({});
}

/** The current pose of one body part of a Character. */
export function partPose(sim: Simulation, characterId: string, part: BodyPartName) {
  const character = sim.snapshot().characters.find((c) => c.id === characterId);
  const pose = character?.bodies.find((b) => b.part === part);
  if (!pose) throw new Error(`no ${part} for ${characterId} in snapshot`);
  return pose;
}
