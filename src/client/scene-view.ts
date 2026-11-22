import * as THREE from 'three';
import type { Arena, BodyPartName, BodyPose, BodyShape, CharacterId, Snapshot } from '../sim';
import type { Ray } from './aim-ray';
import type { CameraPlacement } from './cameras';
import { interpolatePose, type InterpolatedPose } from './interpolate';
// PROTOTYPE: plush Character looks (branch prototype/plush-characters).
import { buildCharacterLook, speciesFor, type CharacterLook } from './plush-prototype/looks';
import type { LookChoice, RenderStats } from './plush-prototype/switcher';

const COLORS = {
  sky: 0x9fd3f5,
  platform: 0xf2e3c6,
  lip: 0xe07a5f,
  killHeight: 0x3d5a80,
  testBody: 0x81b29a,
  player: 0xf4a259,
  dummy: 0x9b8fd4,
  /** A Stunned Character, limp: washed-out grey, whoever it is. */
  stunned: 0xb8b8b8,
  /** The visor on the front of every Character's head, showing which way it faces. */
  visor: 0x1d2b3a,
};

/** The camera's vertical field of view (degrees), in windows at least as wide as tall. */
const VERTICAL_FOV = 60;

export interface SceneViewOptions {
  /** The Character the player controls, drawn in its own colour. */
  readonly playerCharacterId: CharacterId;
  /** PROTOTYPE: which look Characters are drawn in. */
  readonly look: LookChoice;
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
  /** PROTOTYPE: what the last frame cost. */
  stats(): RenderStats;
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

export function createSceneView(container: HTMLElement, arena: Arena, { playerCharacterId, look }: SceneViewOptions): SceneView {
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

  const bodyMeshes = new Map<string, THREE.Mesh>();
  const materials = {
    testBody: new THREE.MeshLambertMaterial({ color: COLORS.testBody }),
    player: new THREE.MeshLambertMaterial({ color: COLORS.player }),
    dummy: new THREE.MeshLambertMaterial({ color: COLORS.dummy }),
    stunned: new THREE.MeshLambertMaterial({ color: COLORS.stunned }),
    visor: new THREE.MeshLambertMaterial({ color: COLORS.visor }),
  };

  // PROTOTYPE: each Character's look, one group per body part.
  const looks = new Map<CharacterId, CharacterLook>();
  function lookFor(character: Snapshot['characters'][number]): CharacterLook {
    let found = looks.get(character.id);
    if (!found) {
      found = buildCharacterLook({
        variant: look.variant,
        species: speciesFor(look.animal, character.id),
        isPlayer: character.id === playerCharacterId,
        shapes: new Map(character.bodies.map((b) => [b.part, b.shape])),
      });
      for (const group of found.parts.values()) scene.add(group);
      looks.set(character.id, found);
    }
    return found;
  }
  // PROTOTYPE: a bobbing marker over the player's head, now that the player isn't drawn in its own colour.
  const playerMarker = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.18, 4), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
  playerMarker.rotation.x = Math.PI;
  playerMarker.visible = false;
  scene.add(playerMarker);

  /** A dark visor across the front (local +z) of a head, so you can see which way a Character faces. */
  function addVisor(head: THREE.Mesh, radius: number): void {
    const visor = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.3, radius * 0.4, radius * 0.5), materials.visor);
    visor.position.set(0, radius * 0.15, radius * 0.75);
    head.add(visor);
  }

  function meshFor(body: BodyPose, material: THREE.Material, part: BodyPartName | undefined): THREE.Mesh {
    let mesh = bodyMeshes.get(body.id);
    if (!mesh) {
      mesh = new THREE.Mesh(geometryFor(body.shape), material);
      mesh.castShadow = true;
      if (part === 'head') addVisor(mesh, body.shape.radius);
      scene.add(mesh);
      bodyMeshes.set(body.id, mesh);
    }
    // A Character's colour changes as it is Stunned and recovers.
    mesh.material = material;
    return mesh;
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

  interface DrawnBody {
    readonly body: BodyPose;
    readonly material: THREE.Material;
    readonly characterId?: CharacterId;
    readonly part?: BodyPartName;
  }

  function allBodies(snapshot: Snapshot): DrawnBody[] {
    const bodies: DrawnBody[] = snapshot.bodies.map((body) => ({ body, material: materials.testBody }));
    for (const character of snapshot.characters) {
      const material = character.stunned ? materials.stunned : character.id === playerCharacterId ? materials.player : materials.dummy;
      for (const body of character.bodies) bodies.push({ body, material, characterId: character.id, part: body.part });
    }
    return bodies;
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
      let focusTorso: InterpolatedPose | undefined;
      const previousById = new Map(allBodies(previous).map(({ body }) => [body.id, body]));
      // A respawned Character jumped there this tick; don't draw it sweeping up from below.
      const respawned = new Set(current.events.filter((e) => e.kind === 'respawn').map((e) => e.characterId));
      const seen = new Set<string>();
      const seenCharacters = new Set<CharacterId>();
      for (const character of current.characters) {
        seenCharacters.add(character.id);
        lookFor(character).setStunned(character.stunned);
      }
      playerMarker.visible = false;
      for (const { body, material, characterId, part } of allBodies(current)) {
        seen.add(body.id);
        const from = characterId !== undefined && respawned.has(characterId) ? undefined : previousById.get(body.id);
        const pose = interpolatePose(from, body, alpha);
        const character = characterId === undefined ? undefined : current.characters.find((c) => c.id === characterId);
        const object = character && part ? lookFor(character).parts.get(part) : meshFor(body, material, part);
        if (!object) continue;
        object.position.set(pose.position.x, pose.position.y, pose.position.z);
        object.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
        if (characterId === focusId && part === 'torso') focusTorso = pose;
        if (characterId === playerCharacterId && part === 'head' && look.variant !== 'capsules') {
          playerMarker.visible = true;
          playerMarker.position.set(pose.position.x, pose.position.y + 0.55 + Math.sin(performance.now() / 250) * 0.04, pose.position.z);
          playerMarker.rotation.y = performance.now() / 600;
        }
      }
      for (const [id, found] of looks) {
        if (seenCharacters.has(id)) continue;
        for (const group of found.parts.values()) scene.remove(group);
        found.dispose();
        looks.delete(id);
      }
      const placement = cameraFor(focusTorso);
      if (placement) place(camera, placement);
      for (const [id, mesh] of bodyMeshes) {
        if (seen.has(id)) continue;
        scene.remove(mesh);
        // The mesh's own geometry and any child's (a head's visor).
        mesh.traverse((part) => {
          if (part instanceof THREE.Mesh) part.geometry.dispose();
        });
        bodyMeshes.delete(id);
      }
      renderer.render(scene, camera);
    },

    stats() {
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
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
