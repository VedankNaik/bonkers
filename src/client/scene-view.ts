import * as THREE from 'three';
import { CHARACTER_BODY_PLAN, type Arena, type BodyPose, type BodyShape, type CharacterId, type Snapshot } from '../sim';
import type { Ray } from './aim-ray';
import type { CameraPlacement } from './cameras';
import { interpolatePose, type InterpolatedPose } from './interpolate';
import { speciesFor } from './plush-layout';
import { createPlushLooks, type CharacterLook } from './plush-look';

const COLORS = {
  sky: 0x9fd3f5,
  platform: 0xf2e3c6,
  lip: 0xe07a5f,
  killHeight: 0x3d5a80,
  testBody: 0x81b29a,
  playerMarker: 0xffd23f,
};

/** The camera's vertical field of view (degrees), in windows at least as wide as tall. */
const VERTICAL_FOV = 60;

/** How high over the player's head centre its marker floats (m), and how far it bobs up and down. */
const MARKER_HEIGHT = 0.6;
const MARKER_BOB = 0.04;

export interface SceneViewOptions {
  /** The Character the player controls, marked by a marker bobbing over its head. */
  readonly playerCharacterId: CharacterId;
}

/** Where to put the camera, given the focus Character's interpolated torso (undefined if it isn't in the snapshot). */
export type CameraFor = (torso: InterpolatedPose | undefined) => CameraPlacement | undefined;

/** A point on the canvas in normalised device coordinates: -1 to 1 across and up. */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface SceneView {
  /** The canvas drawn into; the Orbit camera locks the pointer to it. */
  readonly canvas: HTMLCanvasElement;
  /**
   * Draw bodies interpolated between two consecutive snapshots, from wherever cameraFor places the
   * camera around the focus Character (the player's, unless watching another).
   */
  render(previous: Snapshot, current: Snapshot, alpha: number, cameraFor: CameraFor, focusId: CharacterId): void;
  /** Where a mouse event over the canvas is, as a screen point. */
  screenPointOf(event: MouseEvent): ScreenPoint;
  /** The ray from a camera at `placement` through a point on the canvas. */
  rayThrough(point: ScreenPoint, placement: CameraPlacement): Ray;
}

function geometryFor(shape: BodyShape): THREE.BufferGeometry {
  switch (shape.kind) {
    case 'sphere':
      return new THREE.SphereGeometry(shape.radius, 24, 16);
    case 'capsule':
      // Both the sim's and Three's capsules run along local y.
      return new THREE.CapsuleGeometry(shape.radius, shape.halfHeight * 2, 8, 16);
  }
}

export function createSceneView(container: HTMLElement, arena: Arena, { playerCharacterId }: SceneViewOptions): SceneView {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.sky);
  scene.fog = new THREE.Fog(COLORS.sky, 40, 90);

  const camera = new THREE.PerspectiveCamera(VERTICAL_FOV, 1, 0.1, 200);
  // Builds cursor rays from any placement, matching the drawing camera's projection.
  const rayCamera = camera.clone();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b8fb3, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(8, 20, 6);
  sun.castShadow = true;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -14;
  sun.shadow.camera.right = sun.shadow.camera.top = 14;
  scene.add(sun);

  for (const box of arena.boxes) {
    const { center: c, halfExtents: h } = box;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(h.x * 2, h.y * 2, h.z * 2),
      new THREE.MeshLambertMaterial({ color: box.kind === 'lip' ? COLORS.lip : COLORS.platform }),
    );
    mesh.position.set(c.x, c.y, c.z);
    mesh.receiveShadow = true;
    mesh.castShadow = box.kind === 'lip';
    scene.add(mesh);
  }

  // Faint plane marking the Kill height.
  const killPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshBasicMaterial({ color: COLORS.killHeight, transparent: true, opacity: 0.25, depthWrite: false }),
  );
  killPlane.rotation.x = -Math.PI / 2;
  killPlane.position.y = arena.killHeight;
  scene.add(killPlane);

  // Test bodies: plain spheres.
  const testBodyMeshes = new Map<string, THREE.Mesh>();
  const testBodyMaterial = new THREE.MeshLambertMaterial({ color: COLORS.testBody });
  function testBodyMesh(body: BodyPose): THREE.Mesh {
    let mesh = testBodyMeshes.get(body.id);
    if (!mesh) {
      mesh = new THREE.Mesh(geometryFor(body.shape), testBodyMaterial);
      mesh.castShadow = true;
      scene.add(mesh);
      testBodyMeshes.set(body.id, mesh);
    }
    return mesh;
  }

  // Characters: toon plush animals, one look each, made when a Character first shows up.
  const plushLooks = createPlushLooks(CHARACTER_BODY_PLAN);
  const characterLooks = new Map<CharacterId, CharacterLook>();
  function lookFor(id: CharacterId): CharacterLook {
    let look = characterLooks.get(id);
    if (!look) {
      look = plushLooks.create(speciesFor(id, playerCharacterId));
      for (const group of look.parts.values()) scene.add(group);
      characterLooks.set(id, look);
    }
    return look;
  }

  // A marker bobbing over the player's head, pointing down at it, so you can pick out your own Character.
  const playerMarker = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.18, 4), new THREE.MeshBasicMaterial({ color: COLORS.playerMarker }));
  playerMarker.visible = false;
  scene.add(playerMarker);
  function placePlayerMarker(head: InterpolatedPose | undefined): void {
    playerMarker.visible = head !== undefined;
    if (!head) return;
    const now = performance.now();
    playerMarker.position.set(head.position.x, head.position.y + MARKER_HEIGHT + Math.sin(now / 250) * MARKER_BOB, head.position.z);
    // Point down, spinning slowly.
    playerMarker.rotation.set(Math.PI, now / 600, 0);
  }

  function resize(): void {
    const { clientWidth: w, clientHeight: h } = container;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // In a window taller than wide, widen the view so it is never narrower than VERTICAL_FOV across.
    camera.fov = camera.aspect >= 1 ? VERTICAL_FOV : (2 * Math.atan(Math.tan((VERTICAL_FOV * Math.PI) / 360) / camera.aspect) * 180) / Math.PI;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  /** Every body in a snapshot by id, Characters' and test bodies'. */
  function bodiesById(snapshot: Snapshot): Map<string, BodyPose> {
    const bodies = new Map<string, BodyPose>(snapshot.bodies.map((body) => [body.id, body]));
    for (const character of snapshot.characters) for (const body of character.bodies) bodies.set(body.id, body);
    return bodies;
  }

  function pose(object: THREE.Object3D, { position: p, rotation: q }: InterpolatedPose): void {
    object.position.set(p.x, p.y, p.z);
    object.quaternion.set(q.x, q.y, q.z, q.w);
  }

  function place(target: THREE.PerspectiveCamera, { position, lookAt }: CameraPlacement): void {
    target.position.set(position.x, position.y, position.z);
    target.lookAt(lookAt.x, lookAt.y, lookAt.z);
    target.updateMatrixWorld();
  }

  const raycaster = new THREE.Raycaster();

  return {
    canvas: renderer.domElement,

    render(previous, current, alpha, cameraFor, focusId) {
      const previousById = bodiesById(previous);

      const seenTestBodies = new Set<string>();
      for (const body of current.bodies) {
        seenTestBodies.add(body.id);
        pose(testBodyMesh(body), interpolatePose(previousById.get(body.id), body, alpha));
      }
      for (const [id, mesh] of testBodyMeshes) {
        if (seenTestBodies.has(id)) continue;
        scene.remove(mesh);
        mesh.geometry.dispose();
        testBodyMeshes.delete(id);
      }

      let focusTorso: InterpolatedPose | undefined;
      let playerHead: InterpolatedPose | undefined;
      // A respawned Character jumped there this tick; don't draw it sweeping up from below.
      const respawned = new Set(current.events.filter((e) => e.kind === 'respawn').map((e) => e.characterId));
      const seenCharacters = new Set<CharacterId>();
      for (const character of current.characters) {
        seenCharacters.add(character.id);
        const look = lookFor(character.id);
        look.setStunned(character.stunned);
        for (const body of character.bodies) {
          const from = respawned.has(character.id) ? undefined : previousById.get(body.id);
          const bodyPose = interpolatePose(from, body, alpha);
          const group = look.parts.get(body.part);
          if (group) pose(group, bodyPose);
          if (character.id === focusId && body.part === 'torso') focusTorso = bodyPose;
          if (character.id === playerCharacterId && body.part === 'head') playerHead = bodyPose;
        }
      }
      for (const [id, look] of characterLooks) {
        if (seenCharacters.has(id)) continue;
        // Geometry and materials are shared between looks, so there's nothing of its own to dispose.
        for (const group of look.parts.values()) scene.remove(group);
        characterLooks.delete(id);
      }
      placePlayerMarker(playerHead);

      const placement = cameraFor(focusTorso);
      if (placement) place(camera, placement);
      renderer.render(scene, camera);
    },

    screenPointOf(event) {
      const { clientWidth: width, clientHeight: height } = renderer.domElement;
      return { x: (event.offsetX / width) * 2 - 1, y: 1 - (event.offsetY / height) * 2 };
    },

    rayThrough(point, placement) {
      rayCamera.copy(camera);
      place(rayCamera, placement);
      raycaster.setFromCamera(new THREE.Vector2(point.x, point.y), rayCamera);
      const { origin: o, direction: d } = raycaster.ray;
      return { origin: { x: o.x, y: o.y, z: o.z }, direction: { x: d.x, y: d.y, z: d.z } };
    },
  };
}
