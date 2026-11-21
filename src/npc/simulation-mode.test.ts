import { describe, expect, it } from 'vitest';
import { createSimulation, NO_INPUT, type InputCommand, type Simulation, type Vec3 } from '../sim';
import { ONE_SECOND, partPose } from '../sim/test-support';
import { createSimulationMode, type SimulationMode } from './index';

/** Step the sim with Simulation mode deciding every input, the player's own command being `player`. */
function play(sim: Simulation, mode: SimulationMode, ticks: number, player: InputCommand = NO_INPUT): void {
  for (let i = 0; i < ticks; i++) sim.step(mode.inputs(sim.snapshot(), player));
}

function horizontalGap(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** A player at the centre and two Dummies 4 m apart off to one side. */
async function sandboxWithTwoDummies() {
  const sim = await createSimulation();
  sim.addCharacter({ id: 'player', position: { x: 0, y: 0, z: -5 } });
  sim.addCharacter({ id: 'dummy-0', position: { x: -2, y: 0, z: 3 } });
  sim.addCharacter({ id: 'dummy-1', position: { x: 2, y: 0, z: 3 } });
  const mode = createSimulationMode(sim.arena, { playerId: 'player' });
  return { sim, mode };
}

const dummyGap = (sim: Simulation) => horizontalGap(partPose(sim, 'dummy-0', 'pelvis').position, partPose(sim, 'dummy-1', 'pelvis').position);

describe('Simulation mode', () => {
  it('off, Dummies just stand; on, every Dummy fights as an NPC; off again, they stand', async () => {
    const { sim, mode } = await sandboxWithTwoDummies();

    play(sim, mode, 2 * ONE_SECOND);
    expect(dummyGap(sim)).toBeGreaterThan(3.8);

    mode.setOn(true);
    play(sim, mode, 3 * ONE_SECOND);
    // They went for each other (the player is further off than they are from each other).
    expect(dummyGap(sim)).toBeLessThan(1.2);

    mode.setOn(false);
    const stoppedAt = partPose(sim, 'dummy-0', 'pelvis').position;
    play(sim, mode, 2 * ONE_SECOND);
    expect(mode.inputs(sim.snapshot(), NO_INPUT)['dummy-0']).toBeUndefined();
    expect(horizontalGap(partPose(sim, 'dummy-0', 'pelvis').position, stoppedAt)).toBeLessThan(0.6);
  });

  it("the player's Character handed to an NPC plays itself; taken back, it answers the player's input again straight away", async () => {
    const { sim, mode } = await sandboxWithTwoDummies();
    mode.setOn(true);
    // The player holds 'walk +x' throughout.
    const walkEast: InputCommand = { ...NO_INPUT, move: { x: 1, y: 0, z: 0 } };

    mode.setPlayerHandedOver(true);
    expect(mode.inputs(sim.snapshot(), walkEast).player).not.toBe(walkEast);
    const before = partPose(sim, 'player', 'pelvis').position;
    play(sim, mode, 3 * ONE_SECOND, walkEast);
    // Its NPC went for the Dummies (north, +z), not where the player was steering.
    const handedOverAt = partPose(sim, 'player', 'pelvis').position;
    expect(handedOverAt.z - before.z).toBeGreaterThan(2);

    mode.setPlayerHandedOver(false);
    expect(mode.inputs(sim.snapshot(), walkEast).player).toBe(walkEast);
    play(sim, mode, ONE_SECOND, walkEast);
    expect(partPose(sim, 'player', 'pelvis').position.x - handedOverAt.x).toBeGreaterThan(1);
  });

  it("switched off, it hands the player's Character back; with it off, there is nothing to hand over to", async () => {
    const { sim, mode } = await sandboxWithTwoDummies();
    const walkEast: InputCommand = { ...NO_INPUT, move: { x: 1, y: 0, z: 0 } };

    mode.setOn(true);
    mode.setPlayerHandedOver(true);
    mode.setOn(false);
    expect(mode.playerHandedOver).toBe(false);
    expect(mode.inputs(sim.snapshot(), walkEast).player).toBe(walkEast);

    mode.setPlayerHandedOver(true);
    expect(mode.playerHandedOver).toBe(false);
  });
});
