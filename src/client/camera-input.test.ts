import { describe, expect, it } from 'vitest';
import type { Arena, BodyPose, Vec3 } from '../sim';
import type { AimWorld } from './aim-ray';
import { inputCommandFor, NO_CONTROLS, type ArenaCameraView, type CameraView, type Controls, type OrbitCameraPose } from './camera-input';

const CHARACTER_CHEST = { x: 2, y: 1.5, z: -3 };
/** Nothing to hit: the Orbit camera's screen-centre ray only meets the world when something is there. */
const EMPTY_WORLD: AimWorld = { arena: { boxes: [], killHeight: -15 }, bodies: [] };

function orbit(pose: Partial<OrbitCameraPose> = {}, world: AimWorld = EMPTY_WORLD): CameraView {
  return { mode: 'orbit', pose: { target: CHARACTER_CHEST, yaw: 0, pitch: 0, distance: 5, ...pose }, world };
}

function holding(keys: Partial<Controls>): Controls {
  return { ...NO_CONTROLS, ...keys };
}

describe('Orbit camera input', () => {
  it('W moves away from the camera and D to its right; at yaw 0 the camera looks along +z', () => {
    const camera = orbit({ yaw: 0 });

    expect(inputCommandFor(camera, holding({ forward: true })).move).toEqual({ x: 0, y: 0, z: 1 });
    expect(inputCommandFor(camera, holding({ back: true })).move).toEqual({ x: 0, y: 0, z: -1 });
    // Looking along +z with +y up, the camera's right is -x.
    expect(inputCommandFor(camera, holding({ right: true })).move).toEqual({ x: -1, y: 0, z: 0 });
    expect(inputCommandFor(camera, holding({ left: true })).move).toEqual({ x: 1, y: 0, z: 0 });
  });

  it('WASD turns with the camera yaw', () => {
    // A quarter turn to the left: now looking along +x, so the camera's right is +z.
    const camera = orbit({ yaw: Math.PI / 2 });

    const forward = inputCommandFor(camera, holding({ forward: true })).move;
    const right = inputCommandFor(camera, holding({ right: true })).move;

    expect(forward.x).toBeCloseTo(1);
    expect(forward.z).toBeCloseTo(0);
    expect(right.x).toBeCloseTo(0);
    expect(right.z).toBeCloseTo(1);
  });

  it('movement stays on the ground plane at full speed whatever the camera pitch', () => {
    const lookingDown = orbit({ yaw: 0, pitch: -1 });

    expect(inputCommandFor(lookingDown, holding({ forward: true })).move).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('diagonals are no faster than straight lines, and opposite keys cancel', () => {
    const camera = orbit({ yaw: 0.3 });

    const diagonal = inputCommandFor(camera, holding({ forward: true, right: true })).move;
    expect(Math.hypot(diagonal.x, diagonal.y, diagonal.z)).toBeCloseTo(1);

    const cancelled = inputCommandFor(camera, holding({ forward: true, back: true, left: true, right: true })).move;
    expect(Math.hypot(cancelled.x, cancelled.y, cancelled.z)).toBe(0);
  });

  it('the Aim point is straight ahead along the screen-centre ray, beyond the Character', () => {
    const { aimPoint } = inputCommandFor(orbit({ yaw: 0, pitch: 0 }), NO_CONTROLS);

    expect(aimPoint.x).toBeCloseTo(CHARACTER_CHEST.x);
    expect(aimPoint.y).toBeCloseTo(CHARACTER_CHEST.y);
    expect(aimPoint.z).toBeGreaterThan(CHARACTER_CHEST.z + 0.5);
  });

  it('the Aim point is where the screen-centre ray meets the world: a head under the crosshair is aimed at', () => {
    const head: BodyPose = {
      id: 'dummy/head',
      shape: { kind: 'sphere', radius: 0.17 },
      position: { x: CHARACTER_CHEST.x, y: CHARACTER_CHEST.y, z: CHARACTER_CHEST.z + 2 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    };

    const { aimPoint } = inputCommandFor(orbit({ yaw: 0, pitch: 0 }, { ...EMPTY_WORLD, bodies: [head] }), NO_CONTROLS);

    // On the near side of the head, straight ahead.
    expect(aimPoint.x).toBeCloseTo(head.position.x);
    expect(aimPoint.y).toBeCloseTo(head.position.y);
    expect(aimPoint.z).toBeCloseTo(head.position.z - 0.17);
  });

  it('looking up raises the Aim point, looking down lowers it', () => {
    const aimHeight = (pitch: number) => inputCommandFor(orbit({ pitch }), NO_CONTROLS).aimPoint.y;

    expect(aimHeight(0.5)).toBeGreaterThan(aimHeight(0));
    expect(aimHeight(0)).toBeGreaterThan(aimHeight(-0.5));
  });

  it('passes jump and respawn through', () => {
    const command = inputCommandFor(orbit(), holding({ jump: true, respawn: true }));

    expect(command.jump).toBe(true);
    expect(command.respawn).toBe(true);
    expect(command.hands).toEqual({ left: false, right: false });
    expect(command.raiseHands).toBe(false);
    expect(inputCommandFor(orbit(), NO_CONTROLS)).toMatchObject({ jump: false, respawn: false, move: { x: 0, y: 0, z: 0 } });
  });

  it('the left and right mouse buttons hold the left and right Hands, together or apart', () => {
    expect(inputCommandFor(orbit(), holding({ leftHand: true })).hands).toEqual({ left: true, right: false });
    expect(inputCommandFor(orbit(), holding({ rightHand: true })).hands).toEqual({ left: false, right: true });
    expect(inputCommandFor(orbit(), holding({ leftHand: true, rightHand: true })).hands).toEqual({ left: true, right: true });
  });
});

describe('Arena camera input', () => {
  /** The Arena camera, up behind the Arena's -z edge, looking along +z and down. */
  const CAMERA_AT = { x: 0, y: 12, z: -14 };
  const PLATFORM: Arena = {
    boxes: [{ kind: 'platform', center: { x: 0, y: -0.5, z: 0 }, halfExtents: { x: 10, y: 0.5, z: 10 } }],
    killHeight: -15,
  };

  /** The Arena camera with the cursor over `point`: the cursor ray runs from the camera through it. */
  function arenaLookingAt(point: Vec3, bodies: readonly BodyPose[] = []): ArenaCameraView {
    const d = { x: point.x - CAMERA_AT.x, y: point.y - CAMERA_AT.y, z: point.z - CAMERA_AT.z };
    const length = Math.hypot(d.x, d.y, d.z);
    return {
      mode: 'arena',
      yaw: 0,
      cursorRay: { origin: CAMERA_AT, direction: { x: d.x / length, y: d.y / length, z: d.z / length } },
      world: { arena: PLATFORM, bodies },
    };
  }

  it('the cursor over a point on the Arena makes that point the Aim point', () => {
    const spot = { x: 3, y: 0, z: 2 };

    const { aimPoint } = inputCommandFor(arenaLookingAt(spot), NO_CONTROLS);

    expect(aimPoint.x).toBeCloseTo(spot.x);
    expect(aimPoint.y).toBeCloseTo(spot.y);
    expect(aimPoint.z).toBeCloseTo(spot.z);
  });

  it('the cursor over another Character aims at its body, not the floor behind it', () => {
    const upright = { x: 0, y: 0, z: 0, w: 1 };
    const head: BodyPose = { id: 'dummy/head', shape: { kind: 'sphere', radius: 0.17 }, position: { x: 2, y: 2, z: 3 }, rotation: upright };
    const torso: BodyPose = {
      id: 'dummy/torso',
      shape: { kind: 'capsule', radius: 0.2, halfHeight: 0.2 },
      position: { x: -2, y: 1.4, z: 3 },
      rotation: upright,
    };

    for (const body of [head, torso]) {
      const radius = body.shape.radius;
      const { aimPoint } = inputCommandFor(arenaLookingAt(body.position, [head, torso]), NO_CONTROLS);
      // On the body's near surface: one radius from its centre (the head) or its upright axis (the torso), toward the camera.
      const dx = aimPoint.x - body.position.x;
      const dz = aimPoint.z - body.position.z;
      const fromCentre = body.shape.kind === 'sphere' ? Math.hypot(dx, aimPoint.y - body.position.y, dz) : Math.hypot(dx, dz);
      const fromCamera = Math.hypot(aimPoint.x - CAMERA_AT.x, aimPoint.y - CAMERA_AT.y, aimPoint.z - CAMERA_AT.z);
      const centreFromCamera = Math.hypot(body.position.x - CAMERA_AT.x, body.position.y - CAMERA_AT.y, body.position.z - CAMERA_AT.z);
      expect(fromCentre, body.id).toBeCloseTo(radius, 2);
      expect(fromCamera, body.id).toBeLessThan(centreFromCamera);
    }
  });

  it('pointing past the edge aims at that spot level with the Arena top; pointing at the sky aims along the ray', () => {
    const overTheVoid = { x: 15, y: 0, z: 5 };
    const pastTheEdge = inputCommandFor(arenaLookingAt(overTheVoid), NO_CONTROLS).aimPoint;
    expect(pastTheEdge.x).toBeCloseTo(overTheVoid.x);
    expect(pastTheEdge.y).toBeCloseTo(overTheVoid.y);
    expect(pastTheEdge.z).toBeCloseTo(overTheVoid.z);

    const skyward: ArenaCameraView = { ...arenaLookingAt({ x: 0, y: 0, z: 0 }), cursorRay: { origin: CAMERA_AT, direction: { x: 0, y: 0.6, z: 0.8 } } };
    const atTheSky = inputCommandFor(skyward, NO_CONTROLS).aimPoint;
    expect(Number.isFinite(atTheSky.x) && Number.isFinite(atTheSky.y) && Number.isFinite(atTheSky.z)).toBe(true);
    // Somewhere out ahead along the ray, above the camera.
    expect(atTheSky.z).toBeGreaterThan(CAMERA_AT.z);
    expect(atTheSky.y).toBeGreaterThan(CAMERA_AT.y);
  });

  it('Shift raises the Hands, and WASD moves relative to the Arena camera', () => {
    // Looking along -z (yaw PI): W heads for -z, and the camera's right is +x.
    const camera: ArenaCameraView = { ...arenaLookingAt({ x: 0, y: 0, z: 0 }), yaw: Math.PI };

    const command = inputCommandFor(camera, holding({ raiseHands: true, forward: true }));
    expect(command.raiseHands).toBe(true);
    expect(command.move.x).toBeCloseTo(0);
    expect(command.move.z).toBeCloseTo(-1);

    const right = inputCommandFor(camera, holding({ right: true })).move;
    expect(right.x).toBeCloseTo(1);
    expect(right.z).toBeCloseTo(0);
    expect(inputCommandFor(camera, NO_CONTROLS).raiseHands).toBe(false);
  });

  it('asks the Character to face the Aim point once the cursor has been over the view; the Orbit camera always does', () => {
    const overTheView = arenaLookingAt({ x: 3, y: 0, z: 2 });
    expect(inputCommandFor(overTheView, NO_CONTROLS).faceAimPoint).toBe(true);
    expect(inputCommandFor({ ...overTheView, cursorRay: undefined }, NO_CONTROLS).faceAimPoint).toBe(false);
    expect(inputCommandFor(orbit(), NO_CONTROLS).faceAimPoint).toBe(true);
  });
});
