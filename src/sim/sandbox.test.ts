import { describe, expect, it } from 'vitest';
import { createSimulation, NO_INPUT, TICK_RATE, type SimEvent, type Simulation } from './index';

const ONE_SECOND = TICK_RATE;
/** Beyond the Arena's 10 m half-width, over empty space. */
const OFF_THE_EDGE = { x: 15, y: 0, z: 0 };

interface TimedEvent {
  readonly tick: number;
  readonly event: SimEvent;
}

/** Step with no input, collecting every event emitted along the way. */
function stepCollecting(sim: Simulation, ticks: number): TimedEvent[] {
  const events: TimedEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    sim.step({});
    const snapshot = sim.snapshot();
    for (const event of snapshot.events) events.push({ tick: snapshot.tick, event });
  }
  return events;
}

function pelvisOf(sim: Simulation, characterId: string) {
  const pelvis = sim
    .snapshot()
    .characters.find((c) => c.id === characterId)
    ?.bodies.find((b) => b.part === 'pelvis');
  if (!pelvis) throw new Error(`no pelvis for ${characterId}`);
  return pelvis.position;
}

describe('Ring-out', () => {
  it('a Character placed beyond the edge falls below the Kill height and is rung out', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'faller', position: OFF_THE_EDGE });
    sim.addCharacter({ id: 'stander', position: { x: 0, y: 0, z: 0 } });

    const events = stepCollecting(sim, 3 * ONE_SECOND);

    const ringOuts = events.filter(({ event }) => event.kind === 'ringOut');
    expect(ringOuts.map(({ event }) => event.characterId)).toEqual(['faller']);
  });

  it('a rung-out Character respawns standing on the Arena after the respawn delay', async () => {
    const respawnDelay = 1;
    const sim = await createSimulation({ tuning: { respawnDelay } });
    sim.addCharacter({ id: 'faller', position: OFF_THE_EDGE });

    const events = stepCollecting(sim, 5 * ONE_SECOND);

    const ringOut = events.find(({ event }) => event.kind === 'ringOut');
    const respawn = events.find(({ event }) => event.kind === 'respawn');
    if (!ringOut || !respawn) throw new Error('expected a Ring-out followed by a respawn');
    expect(respawn.event.characterId).toBe('faller');
    expect((respawn.tick - ringOut.tick) / TICK_RATE).toBeCloseTo(respawnDelay, 1);
    // Only one Ring-out: once respawned, it stays on the Arena.
    expect(events.filter(({ event }) => event.kind === 'ringOut')).toHaveLength(1);

    // Standing on the Arena: pelvis about standing height above the platform, inside its edge.
    const pelvis = pelvisOf(sim, 'faller');
    const halfWidth = sim.arena.boxes.find((b) => b.kind === 'platform')?.halfExtents.x ?? 0;
    expect(pelvis.y).toBeGreaterThan(0.6);
    expect(Math.max(Math.abs(pelvis.x), Math.abs(pelvis.z))).toBeLessThan(halfWidth);
  });
});

describe('Self-respawn', () => {
  it('a respawn request respawns the Character on the Arena, before it is rung out', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'player', position: OFF_THE_EDGE });
    // Falling, but not yet down to the Kill height.
    stepCollecting(sim, ONE_SECOND / 2);
    expect(pelvisOf(sim, 'player').y).toBeLessThan(0);

    sim.step({ player: { ...NO_INPUT, respawn: true } });

    expect(sim.snapshot().events).toEqual([{ kind: 'respawn', characterId: 'player' }]);
    const later = stepCollecting(sim, 3 * ONE_SECOND);
    expect(later).toEqual([]);
    expect(pelvisOf(sim, 'player').y).toBeGreaterThan(0.6);
  });

  it('holding the request respawns only once, when it is first made', async () => {
    const sim = await createSimulation();
    sim.addCharacter({ id: 'player', position: { x: 0, y: 0, z: 0 } });

    const respawns: number[] = [];
    for (let i = 0; i < ONE_SECOND; i++) {
      sim.step({ player: { ...NO_INPUT, respawn: true } });
      const snapshot = sim.snapshot();
      if (snapshot.events.some((e) => e.kind === 'respawn')) respawns.push(snapshot.tick);
    }
    sim.step({ player: NO_INPUT });
    sim.step({ player: { ...NO_INPUT, respawn: true } });
    if (sim.snapshot().events.some((e) => e.kind === 'respawn')) respawns.push(sim.snapshot().tick);

    expect(respawns).toEqual([1, ONE_SECOND + 2]);
  });
});
