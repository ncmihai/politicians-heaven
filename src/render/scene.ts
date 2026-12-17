import * as THREE from "three";
import { getStageConfig } from "../game/director";
import type { BiomeKind } from "../game/types";
import { SHARED_GEO } from "./materials";

const BIOME_FOG_TINT: Record<BiomeKind, string> = {
  plaza: "#df8c5b",
  teleporter: "#df8c5b",
  city: "#df8c5b",
  countryside: "#e2bc7a",
  mountain: "#86a8c6",
};

export interface FogTarget {
  colorHex: string;
  near: number;
  far: number;
}

const _tmpStageColor = new THREE.Color();
const _tmpBiomeColor = new THREE.Color();

/** Pure camera-aware, biome-blended linear fog target (65% stage palette + 35% biome tint). */
export function computeTargetFog(
  biome: BiomeKind,
  stage: number,
  cameraMode: CameraMode,
  inMenu = false,
): FogTarget {
  const cfg = getStageConfig(stage);
  _tmpStageColor.set(cfg.fog);
  _tmpBiomeColor.set(BIOME_FOG_TINT[biome]);
  _tmpStageColor.lerp(_tmpBiomeColor, 0.35);
  const near = inMenu ? 28 : cameraMode === "iso" ? 42 : 26;
  const far = inMenu ? 82 : cameraMode === "iso" ? 98 : 74;
  return { colorHex: `#${_tmpStageColor.getHexString()}`, near, far };
}

const fadedMaterialCache = new Map<THREE.Material, THREE.Material>();

function getFadedMaterial(src: THREE.Material): THREE.Material {
  let cached = fadedMaterialCache.get(src);
  if (!cached) {
    cached = src.clone();
    cached.transparent = true;
    cached.opacity = 0.32;
    cached.depthWrite = false;
    fadedMaterialCache.set(src, cached);
  }
  return cached;
}

function setFaded(root: THREE.Object3D, on: boolean): void {
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
    if (on) {
      m.userData.solidMat ??= m.material;
      m.material = getFadedMaterial(m.userData.solidMat as THREE.Material);
    } else if (m.userData.solidMat) {
      m.material = m.userData.solidMat as THREE.Material;
    }
  });
}

function createGoldenHourSky(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.SphereGeometry(180, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color("#2b1d4a") },
      midColor: { value: new THREE.Color("#c85b3c") },
      horizonColor: { value: new THREE.Color("#f6b666") },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
        col = mix(col, topColor, smoothstep(0.24, 0.82, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, mat), mat };
}

export type CameraMode = "iso" | "tps";

/**
 * Dual-camera Golden Hour Three.js scene (Isometric top-down + RoR2 elevated 3rd-Person),
 * lighting, tracking shadow frustum, cursor/crosshair raycasting, reticle, and tall-obstacle occlusion fade.
 */
export class GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly reticle: THREE.Group;
  private readonly raycaster = new THREE.Raycaster();
  private readonly camRay = new THREE.Raycaster();
  private readonly aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.1);
  private readonly faded = new Set<THREE.Object3D>();
  private readonly camTarget = new THREE.Vector3(0, 0.8, 0);
  private readonly tpsCamPos = new THREE.Vector3(0, 6.5, -11);
  private tpsInitialized = false;
  private shakeTrauma = 0;
  private screenShakeEnabled = true;
  private readonly targetFogColor = new THREE.Color("#df8c5b");

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog("#df8c5b", 26, 74);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 240);
    this.camera.position.set(17, 23, 17);
    this.camera.lookAt(0, 0.8, 0);

    // Golden Hour sky dome + warm sun / cool twilight shadows
    const sky = createGoldenHourSky();
    this.sky = sky.mesh;
    this.skyMat = sky.mat;
    this.scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight("#ffc68a", "#4a355d", 1.18);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight("#ffd599", 2.15);
    this.sun.position.set(28, 26, -18);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -32;
    sc.right = 32;
    sc.top = 32;
    sc.bottom = -32;
    sc.near = 2;
    sc.far = 110;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Ground aiming reticle
    this.reticle = new THREE.Group();
    const outer = new THREE.Mesh(
      SHARED_GEO.ring,
      new THREE.MeshBasicMaterial({ color: "#ffe169", transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    outer.rotation.x = -Math.PI / 2;
    outer.scale.setScalar(0.62);
    const dot = new THREE.Mesh(
      SHARED_GEO.shadowDisc,
      new THREE.MeshBasicMaterial({ color: "#ff5a36", transparent: true, opacity: 0.95, depthWrite: false }),
    );
    dot.rotation.x = -Math.PI / 2;
    dot.scale.setScalar(0.14);
    this.reticle.add(outer, dot);
    this.reticle.position.set(0, 0.08, 4);
    this.scene.add(this.reticle);

    this.resize();
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  setScreenShakeEnabled(enabled: boolean): void {
    this.screenShakeEnabled = enabled;
    if (!enabled) this.shakeTrauma = 0;
  }

  addShake(intensity: number): void {
    if (!this.screenShakeEnabled) return;
    this.shakeTrauma = Math.min(1, this.shakeTrauma + intensity);
  }

  setReticle(x: number, z: number, visible: boolean): void {
    this.reticle.visible = visible;
    this.reticle.position.set(x, 0.08, z);
    this.reticle.rotation.y += 0.03;
  }

  screenToAimPlane(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.aimPlane, hit)) {
      return { x: hit.x, z: hit.z };
    }
    return null;
  }

  /** Converts a world position into screen pixel coords + camera-view-space inFront flag (independent of camera.far). */
  worldToScreen(x: number, y: number, z: number): { x: number; y: number; inFront: boolean } {
    const world = new THREE.Vector3(x, y, z);
    const viewZ = world.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
    const v = world.project(this.camera);
    const w = window.innerWidth;
    const h = window.innerHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      inFront: viewZ < 0,
    };
  }

  /** Casts the 3rd-person center crosshair ray onto the combat plane (with horizon fallback). */
  crosshairToAimPlane(playerX: number, playerZ: number, yaw: number): { x: number; z: number } {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0.04), this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.aimPlane, hit)) {
      const dist = Math.hypot(hit.x - playerX, hit.z - playerZ);
      if (dist > 1.0 && dist < 48) {
        return { x: hit.x, z: hit.z };
      }
    }
    return { x: playerX + Math.sin(yaw) * 22, z: playerZ + Math.cos(yaw) * 22 };
  }

  setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) > 0.1) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Switches sky gradient, fog, hemisphere, and directional light colors for the active stage (1/2/3 cycle). */
  setStageTheme(stage: number): void {
    const cfg = getStageConfig(stage);
    (this.skyMat.uniforms.topColor!.value as THREE.Color).set(cfg.sky.top);
    (this.skyMat.uniforms.midColor!.value as THREE.Color).set(cfg.sky.mid);
    (this.skyMat.uniforms.horizonColor!.value as THREE.Color).set(cfg.sky.horizon);
    if (this.scene.fog instanceof THREE.Fog) {
      const target = computeTargetFog("plaza", stage, "tps", false);
      this.scene.fog.color.set(target.colorHex);
      (this.skyMat.uniforms.horizonColor!.value as THREE.Color).set(target.colorHex);
    }
    this.hemi.color.set(cfg.hemiSky);
    this.hemi.groundColor.set(cfg.hemiGround);
    this.sun.color.set(cfg.sun);
  }

  /** Smoothly updates camera-aware linear fog & sky horizon color to match the active biome and stage. */
  updateAtmosphere(
    biome: BiomeKind,
    stage: number,
    cameraMode: CameraMode,
    dt: number,
    enabled: boolean,
    inMenu = false,
  ): void {
    const horizonUniform = this.skyMat.uniforms.horizonColor!.value as THREE.Color;
    if (!enabled) {
      this.scene.fog = null;
      horizonUniform.set(getStageConfig(stage).sky.horizon);
      return;
    }

    const target = computeTargetFog(biome, stage, cameraMode, inMenu);
    this.targetFogColor.set(target.colorHex);

    if (!(this.scene.fog instanceof THREE.Fog)) {
      // Snap immediately when fog transitions false -> true so there is zero 1-frame pop
      this.scene.fog = new THREE.Fog(target.colorHex, target.near, target.far);
      horizonUniform.copy(this.targetFogColor);
      return;
    }

    const alpha = 1 - Math.exp(-2.0 * Math.min(Math.max(dt, 0), 0.1));
    this.scene.fog.color.lerp(this.targetFogColor, alpha);
    this.scene.fog.near += (target.near - this.scene.fog.near) * alpha;
    this.scene.fog.far += (target.far - this.scene.fog.far) * alpha;
    horizonUniform.lerp(this.targetFogColor, alpha);
  }

  /** Resets camera target, shake, and occlusion fade references on world restart. */
  resetCamera(x = 0, z = 0): void {
    this.camTarget.set(x, 0.8, z);
    this.tpsInitialized = false;
    this.shakeTrauma = 0;
    for (const prev of this.faded) setFaded(prev, false);
    this.faded.clear();
  }

  /** Smooth Golden Hour framing for Main Menu (orbit) and Single Player / Lobby (front-facing 3D showcase). */
  updateMenuCamera(elapsed: number, mode: "main" | "showcase"): void {
    if (mode === "showcase") {
      this.setFov(38);
      const angle = Math.sin(elapsed * 0.45) * 0.55;
      this.camera.position.set(Math.sin(angle) * 6.8, 2.45, Math.cos(angle) * 6.8);
      this.camera.lookAt(0, 0.72, 0);
    } else {
      this.setFov(40);
      const angle = elapsed * 0.22 + 0.35;
      this.camera.position.set(Math.sin(angle) * 7.4, 3.1, Math.cos(angle) * 7.4);
      this.camera.lookAt(0, 1.15, 0);
    }
    this.sky.position.set(0, 0, 0);
    this.sun.position.set(28, 26, -18);
    this.sun.target.position.set(0, 0, 0);
    this.reticle.visible = false;
  }

  /** Smooth orbiting Golden Hour preview camera (alias retained for compatibility). */
  updateTitleCamera(elapsed: number): void {
    this.updateMenuCamera(elapsed, "main");
  }

  /** Isometric gameplay camera with smooth follow, subtle cursor aim-lead, shake, and tracking shadows. */
  updateGameCamera(playerX: number, playerZ: number, aimX: number, aimZ: number, dt: number): void {
    this.setFov(42);
    this.tpsInitialized = false;
    const leadDx = aimX - playerX;
    const leadDz = aimZ - playerZ;
    const leadDist = Math.hypot(leadDx, leadDz);
    const clampedLead = Math.min(2.2, leadDist * 0.16);
    const lx = leadDist > 0.1 ? (leadDx / leadDist) * clampedLead : 0;
    const lz = leadDist > 0.1 ? (leadDz / leadDist) * clampedLead : 0;

    const alpha = 1 - Math.exp(-9 * dt);
    this.camTarget.x += (playerX + lx - this.camTarget.x) * alpha;
    this.camTarget.z += (playerZ + lz - this.camTarget.z) * alpha;

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.4);
      const amp = this.shakeTrauma * this.shakeTrauma * 0.65;
      shakeX = (Math.random() - 0.5) * 2 * amp;
      shakeY = (Math.random() - 0.5) * 2 * amp;
    }

    this.camera.position.set(this.camTarget.x + 17 + shakeX, 23 + shakeY, this.camTarget.z + 17);
    this.camera.lookAt(this.camTarget.x, 0.8, this.camTarget.z);

    // Keep sky centered on camera & shadow frustum snapped cleanly around player
    this.sky.position.set(this.camTarget.x, 0, this.camTarget.z);
    const snapX = Math.round(playerX / 2) * 2;
    const snapZ = Math.round(playerZ / 2) * 2;
    this.sun.target.position.set(snapX, 0, snapZ);
    this.sun.position.set(snapX + 28, 26, snapZ - 18);
  }

  /** Elevated Risk-of-Rain-2 style semi-top-down 3rd-person camera behind & well above Șoșoacă. */
  updateTpsCamera(playerX: number, playerZ: number, yaw: number, pitch: number, dt: number): void {
    this.setFov(56);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // Right vector F × Up = (-cos(yaw), 0, sin(yaw))
    const rx = -Math.cos(yaw);
    const rz = Math.sin(yaw);

    const dist = 13.8;
    const shoulder = 0.45;
    const desiredX = playerX - fx * dist * Math.cos(pitch) + rx * shoulder;
    const desiredY = 3.2 + dist * Math.sin(pitch);
    const desiredZ = playerZ - fz * dist * Math.cos(pitch) + rz * shoulder;

    if (!this.tpsInitialized) {
      this.tpsCamPos.set(desiredX, desiredY, desiredZ);
      this.tpsInitialized = true;
    } else {
      const alpha = 1 - Math.exp(-16 * dt);
      this.tpsCamPos.x += (desiredX - this.tpsCamPos.x) * alpha;
      this.tpsCamPos.y += (desiredY - this.tpsCamPos.y) * alpha;
      this.tpsCamPos.z += (desiredZ - this.tpsCamPos.z) * alpha;
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.4);
      const amp = this.shakeTrauma * this.shakeTrauma * 0.42;
      shakeX = (Math.random() - 0.5) * 2 * amp;
      shakeY = (Math.random() - 0.5) * 2 * amp;
    }

    this.camera.position.set(this.tpsCamPos.x + shakeX, this.tpsCamPos.y + shakeY, this.tpsCamPos.z);
    const lookX = playerX + fx * 7.5 + rx * 0.2;
    const lookY = 1.4 - (pitch - 0.46) * 7.0;
    const lookZ = playerZ + fz * 7.5 + rz * 0.2;
    this.camera.lookAt(lookX, lookY, lookZ);

    this.sky.position.set(this.tpsCamPos.x, 0, this.tpsCamPos.z);
    const snapX = Math.round(playerX / 2) * 2;
    const snapZ = Math.round(playerZ / 2) * 2;
    this.sun.target.position.set(snapX, 0, snapZ);
    this.sun.position.set(snapX + 28, 26, snapZ - 18);
  }

  /** Fades tall buildings/columns/trees sitting directly between the isometric camera and the player. */
  updateOcclusionFade(playerX: number, playerZ: number, fadeables: THREE.Object3D[]): void {
    const nextFaded = new Set<THREE.Object3D>();
    const target = new THREE.Vector3(playerX, 1.3, playerZ);
    const dir = new THREE.Vector3().subVectors(target, this.camera.position);
    const dist = dir.length();
    if (dist > 0.1 && fadeables.length > 0) {
      this.camRay.set(this.camera.position, dir.divideScalar(dist));
      this.camRay.far = dist - 0.5;
      const hits = this.camRay.intersectObjects(fadeables, true);
      for (const h of hits) {
        let root: THREE.Object3D = h.object;
        while (root.parent && !fadeables.includes(root)) root = root.parent;
        if (fadeables.includes(root)) nextFaded.add(root);
      }
    }

    for (const prev of this.faded) {
      if (!nextFaded.has(prev)) setFaded(prev, false);
    }
    for (const cur of nextFaded) {
      if (!this.faded.has(cur)) setFaded(cur, true);
    }
    this.faded.clear();
    for (const cur of nextFaded) this.faded.add(cur);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
