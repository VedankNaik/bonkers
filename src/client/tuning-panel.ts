import GUI from 'lil-gui';
import type { Simulation, Tuning } from '../sim';

export interface TuningPanelOptions {
  readonly sim: Simulation;
  readonly addDummy: () => void;
  readonly removeDummy: () => void;
  /** Current number of Dummies, shown in the panel. */
  readonly dummyCount: () => number;
}

type Slider = readonly [key: keyof Tuning, label: string, max: number];

const MOTOR_SLIDERS: readonly Slider[] = [
  ['motorStiffness', 'stiffness', 1000],
  ['motorDamping', 'damping', 100],
];

const BALANCE_SLIDERS: readonly Slider[] = [
  ['pelvisSpring', 'pelvis spring', 1000],
  ['pelvisDamping', 'pelvis damping', 100],
  ['groundDrag', 'ground drag', 20],
  ['uprightTorque', 'upright torque', 1000],
  ['uprightDamping', 'upright damping', 100],
];

const MOVEMENT_SLIDERS: readonly Slider[] = [
  ['moveForce', 'move force', 40],
  ['turnTorque', 'turn torque', 1000],
  ['turnDamping', 'turn damping', 100],
  ['jumpSpeed', 'jump speed', 10],
];

const STEPPING_SLIDERS: readonly Slider[] = [
  ['stepFrequency', 'frequency (Hz)', 6],
  ['stepAngle', 'swing (rad)', 1.2],
  ['stepStiffness', 'hip stiffness', 4000],
  ['stepDamping', 'hip damping', 200],
];

const HAND_SLIDERS: readonly Slider[] = [
  ['reachForce', 'reach force (× weight)', 3],
  ['grabStrength', 'grab strength (× weight)', 6],
  ['carryStrength', 'carry strength (× weight)', 4],
  ['punchStrength', 'punch strength (× weight)', 10],
];

const STUN_SLIDERS: readonly Slider[] = [
  ['stunThreshold', 'threshold (× weight)', 5],
  ['stunDrain', 'drain (per s)', 1],
  ['stunDuration', 'duration (s)', 10],
];

const SANDBOX_SLIDERS: readonly Slider[] = [['respawnDelay', 'respawn delay (s)', 10]];

/**
 * Developer-only tuning panel, kept apart from any player-facing UI so it can
 * be hidden or removed later. Every change goes through the sim's tuning
 * interface and applies to running Characters immediately.
 */
export function createTuningPanel({ sim, addDummy, removeDummy, dummyCount }: TuningPanelOptions): GUI {
  const gui = new GUI({ title: 'Tuning (dev)' });
  // lil-gui edits this copy in place; each edit is forwarded to the sim.
  const values: { -readonly [K in keyof Tuning]: Tuning[K] } = { ...sim.tuning };

  const addSliders = (folder: GUI, sliders: readonly Slider[]) => {
    for (const [key, label, max] of sliders) {
      folder
        .add(values, key, 0, max)
        .name(label)
        .onChange((value: number) => sim.setTuning({ [key]: value }));
    }
  };
  addSliders(gui.addFolder('Joint motors'), MOTOR_SLIDERS);
  addSliders(gui.addFolder('Balance assist'), BALANCE_SLIDERS);
  addSliders(gui.addFolder('Movement'), MOVEMENT_SLIDERS);
  addSliders(gui.addFolder('Stepping'), STEPPING_SLIDERS);
  addSliders(gui.addFolder('Hands'), HAND_SLIDERS);
  addSliders(gui.addFolder('Stun'), STUN_SLIDERS);
  addSliders(gui.addFolder('Sandbox'), SANDBOX_SLIDERS);

  const dummies = gui.addFolder('Dummies');
  const actions = {
    count: dummyCount(),
    add: () => {
      addDummy();
      actions.count = dummyCount();
    },
    remove: () => {
      removeDummy();
      actions.count = dummyCount();
    },
  };
  dummies.add(actions, 'count').name('count').disable().listen();
  dummies.add(actions, 'add').name('add Dummy');
  dummies.add(actions, 'remove').name('remove Dummy');

  return gui;
}
