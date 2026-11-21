// NPCs (GLOSSARY): Characters controlled by the computer, and Simulation mode, which has every
// Dummy fight as one. Headless like the sim (ADR 0002).
export { createNpc, DEFAULT_NPC_TUNING } from './npc';
export type { Npc, NpcOptions, NpcTuning } from './npc';
export { createSimulationMode } from './simulation-mode';
export type { SimulationMode, SimulationModeOptions } from './simulation-mode';
