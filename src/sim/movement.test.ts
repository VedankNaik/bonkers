import { describe, expect, it } from 'vitest';
import { createSimulation, NO_INPUT, type InputCommand, type Simulation, type Vec3 } from './index';
import { ONE_SECOND, partPose, stepFor, UPRIGHT_HEAD_HEIGHT, worstPostureOver } from './test-support';

const UPRIGHT_WHILE_MOVING = Math.cos((20 * Math.PI) / 180);

function moving(move: Vec3): InputCommand {
  return { ...NO_INPUT, move };
}

/** Horizontal direction the pelvis faces (Characters are built facing +z), as a unit vector. */
function facing(sim: Simulation, id: string): Vec3 {
  const q = partPose(sim, id, 'pelvis').rotation;
  // Local +z rotated into world space, flattened.
  const x = 2 * (q.x * q.z + q.w * q.y);
  const z = 1 - 2 * (q.x * q.x + q.y * q.y);
  const length = Math.hypot(x, z);
  return { x: x / length, y: 0, z: z / length };
}

async function standingCharacter(id: string) {
  const sim = await createSimulation();
  sim.addCharacter({ id, position: { x: 0, y: 0, z: 0 } });
  stepFor(sim, ONE_SECOND / 2);
  return sim;
}

describe('walking', () => {
  it('movement input moves the Character in that direction while it stays upright', async () => {
    const sim = await standingCharacter('walker');

    const posture = worstPostureOver(sim, 'walker', 2 * ONE_SECOND, { walker: moving({ x: 1, y: 0, z: 0 }) });

    const pelvis = partPose(sim, 'walker', 'pelvis').position;
    expect(pelvis.x).toBeGreaterThan(1.5);
    expect(Math.abs(pelvis.z)).toBeLessThan(0.5);
    expect(posture.lowestHead).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
    expect(posture.leastUpright).toBeGreaterThan(UPRIGHT_WHILE_MOVING);
  });

  it('turns to face the way it walks, staying upright through the turn', async () => {
    const sim = await standingCharacter('walker');

    const east = worstPostureOver(sim, 'walker', 1.5 * ONE_SECOND, { walker: moving({ x: 1, y: 0, z: 0 }) });
    expect(facing(sim, 'walker').x).toBeGreaterThan(0.9);

    const turnStart = partPose(sim, 'walker', 'pelvis').position;
    const south = worstPostureOver(sim, 'walker', 1.5 * ONE_SECOND, { walker: moving({ x: 0, y: 0, z: -1 }) });
    const turnEnd = partPose(sim, 'walker', 'pelvis').position;

    expect(facing(sim, 'walker').z).toBeLessThan(-0.9);
    expect(turnStart.z - turnEnd.z).toBeGreaterThan(1);
    for (const posture of [east, south]) {
      expect(posture.lowestHead).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
      expect(posture.leastUpright).toBeGreaterThan(UPRIGHT_WHILE_MOVING);
    }
  });

  it('ignores malformed movement input rather than breaking the physics', async () => {
    const sim = await standingCharacter('walker');

    stepFor(sim, ONE_SECOND, { walker: moving({ x: Number.NaN, y: 0, z: Number.POSITIVE_INFINITY }) });

    const pelvis = partPose(sim, 'walker', 'pelvis').position;
    expect(Number.isFinite(pelvis.x) && Number.isFinite(pelvis.y) && Number.isFinite(pelvis.z)).toBe(true);
    expect(Math.hypot(pelvis.x, pelvis.z)).toBeLessThan(0.3);
  });

  it('keeps facing the way it last walked once it stops', async () => {
    const sim = await standingCharacter('walker');
    stepFor(sim, ONE_SECOND, { walker: moving({ x: -1, y: 0, z: 0 }) });

    stepFor(sim, 2 * ONE_SECOND);

    expect(facing(sim, 'walker').x).toBeLessThan(-0.9);
  });
});

describe('stepping', () => {
  /** Largest gap between a Character's legs along the x axis seen while stepping the given ticks. */
  function widestStride(sim: Simulation, id: string, ticks: number, input: InputCommand): number {
    let widest = 0;
    for (let i = 0; i < ticks; i++) {
      sim.step({ [id]: input });
      const left = partPose(sim, id, 'leftLeg').position;
      const right = partPose(sim, id, 'rightLeg').position;
      widest = Math.max(widest, Math.abs(left.x - right.x));
    }
    return widest;
  }

  it('legs swing back and forth while walking, and stay together while standing', async () => {
    const sim = await standingCharacter('walker');
    // Facing +x once it has turned, so the legs stand side by side along z.
    stepFor(sim, ONE_SECOND, { walker: moving({ x: 1, y: 0, z: 0 }) });

    expect(widestStride(sim, 'walker', ONE_SECOND, moving({ x: 1, y: 0, z: 0 }))).toBeGreaterThan(0.2);

    stepFor(sim, ONE_SECOND);
    expect(widestStride(sim, 'walker', ONE_SECOND, NO_INPUT)).toBeLessThan(0.05);
  });
});

describe('jumping', () => {
  /** Standing pelvis height is about 0.86 m. */
  const AIRBORNE_PELVIS_HEIGHT = 1.2;
  const JUMP: InputCommand = { ...NO_INPUT, jump: true };

  /** Number of times the pelvis leaves standing height for the air while stepping the given ticks. */
  function countTakeoffs(sim: Simulation, id: string, ticks: number, input: InputCommand): number {
    let takeoffs = 0;
    let airborne = false;
    for (let i = 0; i < ticks; i++) {
      sim.step({ [id]: input });
      const height = partPose(sim, id, 'pelvis').position.y;
      if (!airborne && height > AIRBORNE_PELVIS_HEIGHT) takeoffs++;
      airborne = height > AIRBORNE_PELVIS_HEIGHT;
    }
    return takeoffs;
  }

  it('a jump press lifts the Character off the Arena, and it lands back on its feet', async () => {
    const sim = await standingCharacter('jumper');

    sim.step({ jumper: JUMP });
    expect(countTakeoffs(sim, 'jumper', ONE_SECOND, NO_INPUT)).toBe(1);

    const posture = worstPostureOver(sim, 'jumper', 2 * ONE_SECOND);
    expect(posture.lowestHead).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
    expect(partPose(sim, 'jumper', 'pelvis').position.y).toBeLessThan(1);
  });

  it('holding jump jumps once, not again on landing', async () => {
    const sim = await standingCharacter('jumper');

    expect(countTakeoffs(sim, 'jumper', 3 * ONE_SECOND, JUMP)).toBe(1);
  });

  it('cannot jump in mid-air', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'jumper', position: { x: 0, y: 5, z: 0 } });
    sim.step({});
    const before = partPose(sim, 'jumper', 'pelvis').position.y;

    stepFor(sim, 5, { jumper: JUMP });

    expect(partPose(sim, 'jumper', 'pelvis').position.y).toBeLessThan(before);
  });
});

describe('facing the Aim point', () => {
  const EAST: Vec3 = { x: 4, y: 1, z: 0 };

  it('asked to face its Aim point, a standing Character turns toward it', async () => {
    const sim = await standingCharacter('aimer');

    stepFor(sim, 1.5 * ONE_SECOND, { aimer: { ...NO_INPUT, aimPoint: EAST, faceAimPoint: true } });

    expect(facing(sim, 'aimer').x).toBeGreaterThan(0.9);
  });

  it('keeps facing the Aim point while walking another way, and stays upright', async () => {
    const sim = await standingCharacter('aimer');
    const aimEastWalkSouth: InputCommand = { ...NO_INPUT, move: { x: 0, y: 0, z: -1 }, aimPoint: EAST, faceAimPoint: true };
    stepFor(sim, ONE_SECOND, { aimer: aimEastWalkSouth });

    const start = partPose(sim, 'aimer', 'pelvis').position;
    const posture = worstPostureOver(sim, 'aimer', ONE_SECOND, { aimer: aimEastWalkSouth });

    // Facing the Aim point (within about 25 degrees) from where it now stands.
    const pelvis = partPose(sim, 'aimer', 'pelvis').position;
    const toAim = { x: EAST.x - pelvis.x, z: EAST.z - pelvis.z };
    const toAimLength = Math.hypot(toAim.x, toAim.z);
    const face = facing(sim, 'aimer');
    expect((face.x * toAim.x + face.z * toAim.z) / toAimLength).toBeGreaterThan(Math.cos((25 * Math.PI) / 180));
    expect(start.z - pelvis.z).toBeGreaterThan(0.8);
    expect(posture.lowestHead).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
  });

  it('without being asked, it ignores the Aim point and keeps facing the way it last moved', async () => {
    const sim = await standingCharacter('aimer');

    stepFor(sim, 1.5 * ONE_SECOND, { aimer: { ...NO_INPUT, aimPoint: EAST } });

    expect(facing(sim, 'aimer').z).toBeGreaterThan(0.9);
  });
});
