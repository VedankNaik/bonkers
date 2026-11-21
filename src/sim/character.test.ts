import { describe, expect, it } from 'vitest';
import { createSimulation } from './index';
import { ONE_SECOND, partPose, stepFor, torsoUprightness, UPRIGHT_HEAD_HEIGHT, worstPostureOver } from './test-support';

describe('Characters', () => {
  it('can be added and removed; the snapshot holds a pose for each of their body parts', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'alice', position: { x: 0, y: 0, z: 0 } });
    sim.addCharacter({ id: 'bob', position: { x: 3, y: 0, z: 0 } });

    const characters = sim.snapshot().characters;
    expect(characters.map((c) => c.id)).toEqual(['alice', 'bob']);
    const parts = characters[0]?.bodies.map((b) => b.part).sort();
    expect(parts).toEqual(
      ['head', 'leftForearm', 'leftLeg', 'leftUpperArm', 'pelvis', 'rightForearm', 'rightLeg', 'rightUpperArm', 'torso'],
    );
    // Body ids are unique across the whole sim, so a renderer can key meshes by them.
    const ids = characters.flatMap((c) => c.bodies.map((b) => b.id));
    expect(new Set(ids).size).toBe(ids.length);

    sim.removeCharacter('alice');
    sim.step({});
    expect(sim.snapshot().characters.map((c) => c.id)).toEqual(['bob']);
  });

  it('rejects a second Character with an id already in use', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'alice', position: { x: 0, y: 0, z: 0 } });
    expect(() => sim.addCharacter({ id: 'alice', position: { x: 3, y: 0, z: 0 } })).toThrow();
  });

  it('removing a Character not in the sim throws', async () => {
    const sim = await createSimulation();
    expect(() => sim.removeCharacter('nobody')).toThrow();
  });
});

describe('Dummy balance', () => {
  it('a Dummy with no input stands and stays upright for several seconds', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 0 } });

    const { lowestHead, leastUpright } = worstPostureOver(sim, 'dummy', 8 * ONE_SECOND);

    expect(lowestHead).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
    expect(leastUpright).toBeGreaterThan(Math.cos((15 * Math.PI) / 180));
    // Stays where it was put rather than drifting off.
    const pelvis = partPose(sim, 'dummy', 'pelvis').position;
    expect(Math.hypot(pelvis.x, pelvis.z)).toBeLessThan(0.3);
  });

  it('recovers its balance after a small shove', async () => {
    // A ball thrown sideways into the chest, from the Dummy's right.
    const sim = await createSimulation({
      testBodies: [{ id: 'ball', radius: 0.25, position: { x: -1.2, y: 1.5, z: 0 }, velocity: { x: 5, y: 1, z: 0 } }],
    });
    sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 0 } });

    const during = worstPostureOver(sim, 'dummy', ONE_SECOND);
    stepFor(sim, 2 * ONE_SECOND);

    // The shove really landed: the Dummy was knocked off vertical...
    expect(during.leastUpright).toBeLessThan(Math.cos((5 * Math.PI) / 180));
    // ...and is back upright, without having fallen.
    expect(during.lowestHead).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);
    expect(torsoUprightness(sim, 'dummy')).toBeGreaterThan(Math.cos((5 * Math.PI) / 180));
  });
});

describe('tuning', () => {
  it('changes apply immediately to running Characters: with motors and balance assist off, a Dummy goes limp', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'dummy', position: { x: 0, y: 0, z: 0 } });
    stepFor(sim, ONE_SECOND);
    expect(partPose(sim, 'dummy', 'head').position.y).toBeGreaterThan(UPRIGHT_HEAD_HEIGHT);

    sim.setTuning({
      motorStiffness: 0,
      motorDamping: 0,
      pelvisSpring: 0,
      pelvisDamping: 0,
      groundDrag: 0,
      uprightTorque: 0,
      uprightDamping: 0,
    });
    stepFor(sim, 3 * ONE_SECOND);

    expect(sim.tuning.motorStiffness).toBe(0);
    // Collapsed in a heap on the Arena.
    expect(partPose(sim, 'dummy', 'head').position.y).toBeLessThan(1);
  });

  it('starting values can be overridden in the config', async () => {
    const sim = await createSimulation({ tuning: { uprightTorque: 123 } });
    expect(sim.tuning.uprightTorque).toBe(123);
  });
});
