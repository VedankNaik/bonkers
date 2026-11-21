import type { Arena, CharacterId, InputCommand, InputsByCharacterId, Snapshot } from '../sim';
import { createNpc, type Npc, type NpcTuning } from './npc';

/**
 * Simulation mode (GLOSSARY): a Sandbox setting in which every Dummy fights as an NPC; the
 * player either keeps control of their own Character or hands it over too and watches.
 *
 * Each tick it turns the latest snapshot and the player's own command into the inputs for the
 * whole Sandbox. Off, only the player plays: Dummies get no input, so they just stand. On, each
 * other Character is played by its own NPC, and so is the player's while handed over; taking it
 * back gives the player control again from the very next tick.
 */

export interface SimulationModeOptions {
  /** The Character the player controls. */
  readonly playerId: CharacterId;
  /** The current NPC tuning, read every tick so changes apply at once; the defaults if omitted. */
  readonly npcTuning?: () => NpcTuning;
}

export interface SimulationMode {
  readonly on: boolean;
  setOn(on: boolean): void;
  /** Whether an NPC plays the player's Character; only ever while Simulation mode is on. */
  readonly playerHandedOver: boolean;
  setPlayerHandedOver(handedOver: boolean): void;
  /** This tick's inputs for every Character, given the latest snapshot and the player's own command. */
  inputs(snapshot: Snapshot, playerCommand: InputCommand): InputsByCharacterId;
}

/** A stable seed from a Character's id, so the same Character always gets the same NPC. */
function seedFor(characterId: CharacterId): number {
  let hash = 2166136261;
  for (let i = 0; i < characterId.length; i++) hash = Math.imul(hash ^ characterId.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export function createSimulationMode(arena: Arena, { playerId, npcTuning }: SimulationModeOptions): SimulationMode {
  let on = false;
  let playerHandedOver = false;
  /** One NPC per Character it plays, made on first need. */
  const npcs = new Map<CharacterId, Npc>();

  function npcFor(characterId: CharacterId): Npc {
    let npc = npcs.get(characterId);
    if (!npc) {
      npc = createNpc(arena, { characterId, seed: seedFor(characterId), ...(npcTuning ? { tuning: npcTuning } : {}) });
      npcs.set(characterId, npc);
    }
    return npc;
  }

  return {
    get on() {
      return on;
    },

    setOn(isOn) {
      on = isOn;
      if (on) return;
      // Off, the player has their Character back, and NPCs start afresh next time.
      playerHandedOver = false;
      npcs.clear();
    },

    get playerHandedOver() {
      return playerHandedOver;
    },

    setPlayerHandedOver(handedOver) {
      playerHandedOver = on && handedOver;
      if (!handedOver) npcs.delete(playerId);
    },

    inputs(snapshot, playerCommand) {
      const inputs: Record<CharacterId, InputCommand> = { [playerId]: playerCommand };
      if (!on) return inputs;
      const present = new Set(snapshot.characters.map((c) => c.id));
      for (const id of npcs.keys()) if (!present.has(id)) npcs.delete(id);
      for (const { id } of snapshot.characters) {
        if (id === playerId && !playerHandedOver) continue;
        inputs[id] = npcFor(id).command(snapshot);
      }
      return inputs;
    },
  };
}
