import RAPIER from '@dimforge/rapier3d-compat';
import { buildArena } from './arena';
import type { BodyPose, InputsByCharacterId, Simulation, SimulationConfig, Snapshot, TestBodySpec } from './types';

export const TICK_RATE = 60;
const GRAVITY = { x: 0, y: -9.81, z: 0 };

let rapierReady: Promise<void> | undefined;

function initRapier(): Promise<void> {
  rapierReady ??= RAPIER.init();
  return rapierReady;
}

interface TrackedBody {
  readonly spec: TestBodySpec;
  readonly body: RAPIER.RigidBody;
}

export async function createSimulation(config: SimulationConfig = {}): Promise<Simulation> {
  await initRapier();

  const world = new RAPIER.World(GRAVITY);
  world.timestep = 1 / TICK_RATE;

  const arena = buildArena();
  for (const box of arena.boxes) {
    const { center: c, halfExtents: h } = box;
    world.createCollider(RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(c.x, c.y, c.z));
  }

  const bodies: TrackedBody[] = (config.testBodies ?? []).map((spec) => {
    const { x, y, z } = spec.position;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z));
    world.createCollider(RAPIER.ColliderDesc.ball(spec.radius), body);
    return { spec, body };
  });

  let tick = 0;

  return {
    arena,

    // Inputs are unused until Characters exist.
    step(_inputs: InputsByCharacterId): void {
      world.step();
      tick++;
    },

    snapshot(): Snapshot {
      const poses: BodyPose[] = bodies.map(({ spec, body }) => {
        const t = body.translation();
        const r = body.rotation();
        return {
          id: spec.id,
          shape: { kind: 'sphere', radius: spec.radius },
          position: { x: t.x, y: t.y, z: t.z },
          rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
        };
      });
      return { tick, bodies: poses, events: [] };
    },

    dispose(): void {
      world.free();
    },
  };
}
