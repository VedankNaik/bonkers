// Helpers shared by the sim's tests. They drive the sim only through its public interface.
import {
  createSimulation,
  NO_INPUT,
  TICK_RATE,
  type BodyPartName,
  type HandSide,
  type InputCommand,
  type InputsByCharacterId,
  type Simulation,
  type TestBodySpec,
  type Vec3,
} from './index';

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

/** A Character's current snapshot. */
function characterOf(sim: Simulation, characterId: string) {
  const character = sim.snapshot().characters.find((c) => c.id === characterId);
  if (!character) throw new Error(`no ${characterId} in snapshot`);
  return character;
}

/** What one of a Character's Hands is doing. */
export function handState(sim: Simulation, characterId: string, side: HandSide) {
  return characterOf(sim, characterId).hands[side];
}

/** Input holding the given Hands' buttons (none by default) with the Aim point at `aimPoint`. */
export function holding(aimPoint: Vec3, hands: readonly HandSide[]): InputCommand {
  return { ...NO_INPUT, aimPoint, hands: { left: hands.includes('left'), right: hands.includes('right') } };
}

/**
 * A fresh Sandbox with two Characters settled on their feet: `first` at the Arena's centre,
 * facing +z, and `second` standing `gap` metres in front of it.
 */
export async function facingPair(first: string, second: string, gap: number): Promise<Simulation> {
  const sim = await createSimulation();
  sim.addCharacter({ id: first, position: { x: 0, y: 0, z: 0 } });
  sim.addCharacter({ id: second, position: { x: 0, y: 0, z: gap } });
  stepFor(sim, ONE_SECOND / 2);
  return sim;
}

/** A Character's Stun meter (0 empty, 1 full) and whether it is Stunned. */
export function stunOf(sim: Simulation, characterId: string) {
  const { stunMeter, stunned } = characterOf(sim, characterId);
  return { meter: stunMeter, stunned };
}

/** Horizontal direction a Character's pelvis faces (Characters are built facing +z), as a unit vector. */
export function facing(sim: Simulation, characterId: string): Vec3 {
  const q = partPose(sim, characterId, 'pelvis').rotation;
  // Local +z rotated into world space, flattened.
  const x = 2 * (q.x * q.z + q.w * q.y);
  const z = 1 - 2 * (q.x * q.x + q.y * q.y);
  const length = Math.hypot(x, z);
  return { x: x / length, y: 0, z: z / length };
}

/**
 * Heavy balls dropped one after another onto the head of a Character standing at `at`, landing
 * from about 1 s in: enough hard head impacts to Stun it.
 */
export function ballsToStun(at: Vec3): TestBodySpec[] {
  const gravity = 9.81;
  return [1, 1.08, 1.16, 1.24].map((seconds, i) => ({
    id: `ball${i}`,
    radius: 0.25,
    position: { x: at.x, y: 2 + (gravity * seconds * seconds) / 2, z: at.z },
  }));
}

/** Which of a Character's Hands are Grabbing the given other Character. */
export function handsGrabbing(sim: Simulation, characterId: string, grabbedId: string): HandSide[] {
  return (['left', 'right'] as const).filter((side) => {
    const hand = handState(sim, characterId, side);
    return hand.state === 'grabbing' && hand.grabbed.kind === 'character' && hand.grabbed.characterId === grabbedId;
  });
}

/** Whether either of a Character's Hands is Punching. */
export function punching(sim: Simulation, characterId: string): boolean {
  return (['left', 'right'] as const).some((side) => handState(sim, characterId, side).state === 'punching');
}

