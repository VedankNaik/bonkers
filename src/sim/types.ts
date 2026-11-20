export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Quat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export type CharacterId = string;

export type HandSide = 'left' | 'right';

/**
 * One Character's input for one tick. The sim never knows about cameras:
 * movement and the Aim point arrive already in world space.
 */
export interface InputCommand {
  /** World-space, camera-relative movement direction on the ground plane (length <= 1). */
  readonly move: Vec3;
  readonly jump: boolean;
  /** Whether each Hand's button is held this tick. Tap vs hold is decided inside the sim. */
  readonly hands: Readonly<Record<HandSide, boolean>>;
  readonly aimPoint: Vec3;
  readonly raiseHands: boolean;
  readonly respawn: boolean;
}

export type InputsByCharacterId = Readonly<Record<CharacterId, InputCommand>>;

/** A loose sphere dropped into the Arena; scaffolding until Characters exist. */
export interface TestBodySpec {
  readonly id: string;
  readonly radius: number;
  readonly position: Vec3;
}

export interface SimulationConfig {
  readonly testBodies?: readonly TestBodySpec[];
}

export type BodyShape = { readonly kind: 'sphere'; readonly radius: number };

export interface BodyPose {
  readonly id: string;
  readonly shape: BodyShape;
  readonly position: Vec3;
  readonly rotation: Quat;
}

/** Events emitted during a tick (Ring-out, respawn, ...). None exist yet. */
export type SimEvent = never;

export interface Snapshot {
  /** Number of ticks stepped so far. */
  readonly tick: number;
  readonly bodies: readonly BodyPose[];
  readonly events: readonly SimEvent[];
}

export type ArenaPartKind = 'platform' | 'lip';

export interface ArenaBox {
  readonly kind: ArenaPartKind;
  readonly center: Vec3;
  readonly halfExtents: Vec3;
}

/** Static Arena geometry. The platform's top surface is at y = 0. */
export interface Arena {
  readonly boxes: readonly ArenaBox[];
  /** Height below which a falling Character is rung out. */
  readonly killHeight: number;
}

export interface Simulation {
  readonly arena: Arena;
  /** Advance exactly one fixed tick of 1 / TICK_RATE seconds. */
  step(inputs: InputsByCharacterId): void;
  snapshot(): Snapshot;
  /** Free the underlying physics world. The sim must not be used afterwards. */
  dispose(): void;
}
