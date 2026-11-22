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
  /** Whether each Hand's button is held this tick. Tap (Punch) vs hold (reach and Grab) is decided inside the sim. */
  readonly hands: Readonly<Record<HandSide, boolean>>;
  readonly aimPoint: Vec3;
  /**
   * Turn to face the Aim point (as the Arena camera asks) rather than the way the Character last
   * moved; ignored while hanging on to the Arena.
   */
  readonly faceAimPoint: boolean;
  /** Raise both Hands overhead: they reach up there rather than toward the Aim point. */
  readonly raiseHands: boolean;
  readonly respawn: boolean;
}

export type InputsByCharacterId = Readonly<Record<CharacterId, InputCommand>>;

/** A loose sphere dropped or thrown into the Arena; scaffolding for tests. */
export interface TestBodySpec {
  readonly id: string;
  readonly radius: number;
  readonly position: Vec3;
  /** Initial velocity; at rest if omitted. */
  readonly velocity?: Vec3;
}

export interface SimulationConfig {
  readonly testBodies?: readonly TestBodySpec[];
  /** Overrides for the starting Tuning values. */
  readonly tuning?: Partial<Tuning>;
}

export interface CharacterSpec {
  readonly id: CharacterId;
  /**
   * Ground point the Character stands on (between its feet). It respawns here too,
   * or at the Arena's centre if this point is not on the Arena.
   */
  readonly position: Vec3;
}

/**
 * Live feel values (ADR 0001). Stiffness and damping are acceleration-based,
 * so they mean the same thing whatever a body part weighs.
 */
export interface Tuning {
  /**
   * Physics solver iterations per tick (whole number, at least 1). More keep joints and joint
   * limits from giving under load (carrying, throwing, hard hits), at a proportional cost in
   * physics time.
   */
  readonly solverIterations: number;
  /** Joint motor stiffness pulling each joint toward the standing pose (1/s^2). */
  readonly motorStiffness: number;
  /** Joint motor damping (1/s). */
  readonly motorDamping: number;
  /** Pelvis spring stiffness holding the pelvis at standing height (1/s^2). */
  readonly pelvisSpring: number;
  /** Pelvis spring damping (1/s). */
  readonly pelvisDamping: number;
  /** Damping of the pelvis's horizontal velocity while on the ground, so Characters don't skate (1/s). */
  readonly groundDrag: number;
  /** Upright torque stiffness keeping the torso vertical (1/s^2). */
  readonly uprightTorque: number;
  /** Upright torque damping (1/s). */
  readonly uprightDamping: number;
  /** Horizontal acceleration toward the movement direction while on the ground (m/s^2). Top speed is moveForce / groundDrag. */
  readonly moveForce: number;
  /** Torque stiffness turning the Character to face the way it last moved (1/s^2). */
  readonly turnTorque: number;
  /** Turning torque damping (1/s). */
  readonly turnDamping: number;
  /** Upward speed a jump gives the whole body (m/s). */
  readonly jumpSpeed: number;
  /** Full stepping cycles (a step with each leg) per second while moving (Hz). */
  readonly stepFrequency: number;
  /** How far each leg swings forward and back from vertical while stepping (radians). */
  readonly stepAngle: number;
  /** Hip motor stiffness swinging the legs (1/s^2); stiffer than the other joints so steps beat foot friction. */
  readonly stepStiffness: number;
  /** Hip motor damping for the leg swing (1/s). */
  readonly stepDamping: number;
  /** Seconds a rung-out Character waits before respawning in the Sandbox. */
  readonly respawnDelay: number;
  /**
   * Strongest pull each Hand's arm makes toward where it reaches, in multiples of the
   * Character's own weight. Above 0.5, two Hands can haul the Character up a ledge.
   */
  readonly reachForce: number;
  /** Strongest pull each Grab withstands before it slips off, in multiples of the Character's own weight. */
  readonly grabStrength: number;
  /**
   * Strongest pull each Hand's arm makes while it has Grabbed another Character (carrying,
   * dragging or throwing them), in multiples of the Character's own weight. Above 0.5, two Hands
   * can lift a limp Character of the same weight off the floor.
   */
  readonly carryStrength: number;
  /** Strongest force a Punch swings its Hand with, in multiples of the Character's own weight. */
  readonly punchStrength: number;
  /**
   * Contact force on the head, in multiples of the Character's own weight, above which an
   * impact counts as hard and fills the Stun meter (by how far, and for how long, it is exceeded).
   */
  readonly stunThreshold: number;
  /** How fast the Stun meter drains while not Stunned (full meters per second). */
  readonly stunDrain: number;
  /** How long a Stun lasts once the meter fills (s). */
  readonly stunDuration: number;
}

/** A capsule's axis is its local y axis; halfHeight excludes the end caps. */
export type BodyShape =
  | { readonly kind: 'sphere'; readonly radius: number }
  | { readonly kind: 'capsule'; readonly radius: number; readonly halfHeight: number };

export interface BodyPose {
  /** Unique across the whole sim. */
  readonly id: string;
  readonly shape: BodyShape;
  readonly position: Vec3;
  readonly rotation: Quat;
}

export type BodyPartName =
  | 'head'
  | 'torso'
  | 'pelvis'
  | 'leftUpperArm'
  | 'leftForearm'
  | 'rightUpperArm'
  | 'rightForearm'
  | 'leftLeg'
  | 'rightLeg';

export interface BodyPartPose extends BodyPose {
  readonly part: BodyPartName;
}

/** What a Hand has hold of: one of a Character's body parts, or a piece of the Arena. */
export type GrabTarget =
  | { readonly kind: 'character'; readonly characterId: CharacterId; readonly part: BodyPartName }
  | { readonly kind: 'arena'; readonly part: ArenaPartKind };

/**
 * What a Hand is doing.
 * - idle: its button is not held; the arm hangs in the standing pose.
 * - reaching: its button is held and it is extending toward the Aim point, or the Hands are
 *   raised and it is reaching overhead.
 * - grabbing: it touched something while reaching (held past a tap) and is holding on.
 * - punching: its button was tapped (pressed and released quickly); it swings toward the
 *   Aim point and never Grabs.
 */
export type HandSnapshot =
  | { readonly state: 'idle' }
  | { readonly state: 'reaching' }
  | { readonly state: 'punching' }
  | { readonly state: 'grabbing'; readonly grabbed: GrabTarget };

export interface CharacterSnapshot {
  readonly id: CharacterId;
  readonly bodies: readonly BodyPartPose[];
  readonly hands: Readonly<Record<HandSide, HandSnapshot>>;
  /** Stun meter: 0 empty, 1 full (which Stuns the Character). */
  readonly stunMeter: number;
  /** Stunned: limp, holding nothing and ignoring its input until the Stun duration is over. */
  readonly stunned: boolean;
}

/**
 * Something that happened to a Character during a tick.
 * - ringOut: its body fell below the Kill height.
 * - respawn: it was put back standing on the Arena (after a Ring-out, or on request).
 */
export interface SimEvent {
  readonly kind: 'ringOut' | 'respawn';
  readonly characterId: CharacterId;
}

export interface Snapshot {
  /** Number of ticks stepped so far. */
  readonly tick: number;
  /** Loose test bodies. */
  readonly bodies: readonly BodyPose[];
  /** In the order they were added. */
  readonly characters: readonly CharacterSnapshot[];
  /** Events emitted during the most recent tick, in order. */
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
  /** Current Tuning values. */
  readonly tuning: Tuning;
  /** Add a Character standing at spec.position. Throws if the id is already in use. */
  addCharacter(spec: CharacterSpec): void;
  /** Throws if no Character has this id. */
  removeCharacter(id: CharacterId): void;
  /** Change Tuning values; applies to every Character from the next tick. */
  setTuning(changes: Partial<Tuning>): void;
  /** Advance exactly one fixed tick of 1 / TICK_RATE seconds. A Character with no input is a Dummy. */
  step(inputs: InputsByCharacterId): void;
  snapshot(): Snapshot;
}
