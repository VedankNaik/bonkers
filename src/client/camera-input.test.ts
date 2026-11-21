import { describe, expect, it } from 'vitest';
import { inputCommandFor, NO_CONTROLS, type CameraView, type Controls, type OrbitCameraPose } from './camera-input';

const CHARACTER_CHEST = { x: 2, y: 1.5, z: -3 };

function orbit(pose: Partial<OrbitCameraPose> = {}): CameraView {
  return { mode: 'orbit', pose: { target: CHARACTER_CHEST, yaw: 0, pitch: 0, distance: 5, ...pose } };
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
