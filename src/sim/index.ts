// Public interface of the headless simulation (ADR 0002). Rapier stays behind it.
export { NO_INPUT } from './input';
export { createSimulation, TICK_RATE } from './simulation';
export type * from './types';
export { CHARACTER_BODY_PLAN, type BodyPlan, type BodyPartPlan, type JointPlan } from './body-plan';
