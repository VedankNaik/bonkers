import * as THREE from 'three';
import type { Arena, BodyPartName, BodyPose, BodyShape, CharacterId, Snapshot } from '../sim';
import { orbitCameraPosition, type OrbitCameraPose } from './camera-input';
import { interpolatePose, type InterpolatedPose } from './interpolate';

const COLORS = {
  sky: 0x9fd3f5,
  platform: 0xf2e3c6,
  lip: 0xe07a5f,
  killHeight: 0x3d5a80,
  testBody: 0x81b29a,
  player: 0xf4a259,
  dummy: 0x9b8fd4,
};

export interface SceneViewOptions {
  /** The Character the player controls, drawn in its own colour. */
  readonly playerCharacterId: CharacterId;
}

/** The Orbit camera's pose around the player's (interpolated) torso. */
export type CameraPoseAround = (torso: InterpolatedPose) => OrbitCameraPose;

export interface SceneView {
  /** The canvas drawn into; the Orbit camera locks the pointer to it. */
  readonly canvas: HTMLCanvasElement;
  /** Draw bodies interpolated between two consecutive snapshots, seen from the Orbit camera. */
  render(previous: Snapshot, current: Snapshot, alpha: number, cameraPoseAround: CameraPoseAround): void;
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

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);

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

  const bodyMeshes = new Map<string, THREE.Mesh>();
  const materials = {
    testBody: new THREE.MeshLambertMaterial({ color: COLORS.testBody }),
    player: new THREE.MeshLambertMaterial({ color: COLORS.player }),
    dummy: new THREE.MeshLambertMaterial({ color: COLORS.dummy }),
  };

  function meshFor(body: BodyPose, material: THREE.Material): THREE.Mesh {
    let mesh = bodyMeshes.get(body.id);
    if (!mesh) {
      mesh = new THREE.Mesh(geometryFor(body.shape), material);
      mesh.castShadow = true;
      scene.add(mesh);
      bodyMeshes.set(body.id, mesh);
    }
    return mesh;
  }

  function resize(): void {
    const { clientWidth: w, clientHeight: h } = container;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  interface DrawnBody {
    readonly body: BodyPose;
    readonly material: THREE.Material;
    readonly characterId?: CharacterId;
    readonly part?: BodyPartName;
  }

  function allBodies(snapshot: Snapshot): DrawnBody[] {
    const bodies: DrawnBody[] = snapshot.bodies.map((body) => ({ body, material: materials.testBody }));
    for (const character of snapshot.characters) {
      const material = character.id === playerCharacterId ? materials.player : materials.dummy;
      for (const body of character.bodies) bodies.push({ body, material, characterId: character.id, part: body.part });
    }
    return bodies;
  }

  function placeCamera(pose: OrbitCameraPose): void {
    const position = orbitCameraPosition(pose);
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
  }

  return {
    canvas: renderer.domElement,

    render(previous, current, alpha, cameraPoseAround) {
      const previousById = new Map(allBodies(previous).map(({ body }) => [body.id, body]));
      // A respawned Character jumped there this tick; don't draw it sweeping up from below.
      const respawned = new Set(current.events.filter((e) => e.kind === 'respawn').map((e) => e.characterId));
      const seen = new Set<string>();
      for (const { body, material, characterId, part } of allBodies(current)) {
        seen.add(body.id);
        const from = characterId !== undefined && respawned.has(characterId) ? undefined : previousById.get(body.id);
        const pose = interpolatePose(from, body, alpha);
        const mesh = meshFor(body, material);
        mesh.position.set(pose.position.x, pose.position.y, pose.position.z);
        mesh.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
        if (characterId === playerCharacterId && part === 'torso') placeCamera(cameraPoseAround(pose));
      }
      for (const [id, mesh] of bodyMeshes) {
        if (seen.has(id)) continue;
        scene.remove(mesh);
        mesh.geometry.dispose();
        bodyMeshes.delete(id);
      }
      renderer.render(scene, camera);
    },
  };
}
