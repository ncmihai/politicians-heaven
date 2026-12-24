import * as THREE from "three";
import type { BiomeKind } from "../game/types";
import { InkPass, createInkSky, inkShaders } from "./ink";
import { inRedInk, SHARED_GEO } from "./materials";
import { Impact } from "./impact";
import { INK, editionOf } from "./palette";
import { aimOnGround, peephole, raisedBy } from "./terrain";

inkShaders();

/** Distance fades into the paper, with a hint of the place. */
const BIOME_FOG_TINT: Record<BiomeKind, string> = {
  plaza: "#ffe9c8",
  teleporter: "#ffe9c8",
  centru: "#ffe9c8",
  birouri: "#c9d8ff",
  blocuri: "#efe6d6",
  vile: "#dcebb8",
  parc: "#d3e8b0",
  padure: "#bfe0cf",
  afara: "#f4f1e6",
};

export interface FogTarget {
  colorHex: string;
  near: number;
  far: number;
}

/** How far behind you the camera likes to be, and the closest it comes. */
const CAMERA_BACK = 13.8;
const CAMERA_CLOSEST = 5;
/** Radius of the window through the houses, in pixels on a screen 900 px tall. */
const PEEPHOLE = 78;
/** Above the plaza tiles, which are up to 0.225 thick. */
const RETICLE_Y = 0.28;
const HEMI_INTENSITY = 1.3;
const SUN_INTENSITY = 2.2;
const BLACKOUT_FOG = new THREE.Color("#0c1240");
const _tmpStageColor = new THREE.Color();
const _tmpBiomeColor = new THREE.Color();

/** Pure camera-aware linear fog target: the paper of the stage with a hint of the biome. */
export function computeTargetFog(
  biome: BiomeKind,
  stage: number,
  cameraMode: CameraMode,
): FogTarget {
  _tmpStageColor.set(editionOf(stage).horizon);
  _tmpBiomeColor.set(BIOME_FOG_TINT[biome]);
  _tmpStageColor.lerp(_tmpBiomeColor, 0.25);
  const near = cameraMode === "iso" ? 42 : 26;
  const far = cameraMode === "iso" ? 98 : 74;
  return { colorHex: `#${_tmpStageColor.getHexString()}`, near, far };
}

export type CameraMode = "iso" | "tps";

/**
 * Dual-camera Three.js scene (Isometric top-down + RoR2 elevated 3rd-Person) printed in ink: lighting, tracking shadow
 * frustum, cursor/crosshair raycasting, reticle, the marker over your head, and the window through houses that hide you.
 */
export class GameScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly ink: InkPass;
  private readonly sky = createInkSky();
  private readonly reticle: THREE.Group;
  private readonly you: THREE.Group;
  private readonly raycaster = new THREE.Raycaster();
  private readonly camTarget = new THREE.Vector3(0, 0.8, 0);
  private readonly tpsCamPos = new THREE.Vector3(0, 6.5, -11);
  private tpsInitialized = false;
  private sprintFov = 0;
  /** 0 looks ahead of the player, 1 at the player: once they are on the ground, that is where the story is. */
  private onPlayer = 0;
  private cameraBack = CAMERA_BACK;
  readonly impact = new Impact();
  /** The one the photographer of the front page uses. */
  private readonly press = new THREE.PerspectiveCamera(36, 1, 0.3, 240);
  private blackout = false;
  private dark = 0;
  private readonly targetFogColor = new THREE.Color("#fff1d8");

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog("#fff1d8", 26, 74);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.ink = new InkPass(this.renderer);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 240);
    this.camera.position.set(17, 23, 17);
    this.camera.lookAt(0, 0.8, 0);

    this.scene.add(this.sky.mesh);

    this.hemi = new THREE.HemisphereLight("#ffffff", "#ffffff", HEMI_INTENSITY);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight("#ffffff", SUN_INTENSITY);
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
      new THREE.MeshBasicMaterial({ color: INK.navy, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
    );
    outer.rotation.x = -Math.PI / 2;
    outer.scale.setScalar(0.62);
    const dot = new THREE.Mesh(
      SHARED_GEO.shadowDisc,
      new THREE.MeshBasicMaterial({ color: INK.navy, transparent: true, opacity: 0.95, depthWrite: false }),
    );
    dot.rotation.x = -Math.PI / 2;
    dot.scale.setScalar(0.14);
    this.reticle.add(outer, dot);
    this.reticle.position.set(0, RETICLE_Y, 4);
    this.scene.add(this.reticle);

    // You, wherever the crowd hides you: drawn over everything, for the isometric camera
    this.you = new THREE.Group();
    for (const [color, size, order] of [[INK.navy, 0.62, 20], [INK.yellow, 0.42, 21]] as const) {
      const arrow = new THREE.Mesh(
        SHARED_GEO.cone4,
        new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, fog: false }),
      );
      arrow.rotation.x = Math.PI;
      arrow.scale.set(size, size * 1.15, size);
      arrow.renderOrder = order;
      this.you.add(arrow);
    }
    this.you.visible = false;
    this.scene.add(this.you);

    this.setStageTheme(1);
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
    this.impact.enabled = enabled;
  }

  /** "Pană de curent": the lights go out and the fog closes in, both eased in updateAtmosphere. */
  setBlackout(on: boolean): void {
    this.blackout = on;
  }

  /** `sway` (0–1) widens the ring: shots fired while sprinting go astray. */
  setReticle(x: number, z: number, visible: boolean, sway = 0): void {
    this.reticle.visible = visible;
    this.reticle.scale.setScalar(1 + 1.6 * sway);
    this.reticle.position.set(x, RETICLE_Y, z);
    this.reticle.rotation.y += 0.03;
  }

  screenToAimPlane(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    return aimOnGround(this.raycaster.ray);
  }

  private readonly frustum = new THREE.Frustum();
  private readonly view = new THREE.Matrix4();
  private readonly somebody = new THREE.Sphere(new THREE.Vector3(), 5);

  /** Could the camera see somebody standing at (x, z), or the shadow they cast? Asked for every enemy; see takeAim. */
  readonly sees = (x: number, z: number): boolean => {
    this.somebody.center.set(x, 1.5 + raisedBy(x, z), z);
    return this.frustum.intersectsSphere(this.somebody);
  };

  /** Has to run after the camera has moved and before anybody asks what it sees. */
  takeAim(): void {
    this.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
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
    const hit = aimOnGround(this.raycaster.ray);
    if (hit) {
      const dist = Math.hypot(hit.x - playerX, hit.z - playerZ);
      if (dist > 1.0 && dist < 48) return hit;
    }
    return { x: playerX + Math.sin(yaw) * 22, z: playerZ + Math.cos(yaw) * 22 };
  }

  /** The paper at the horizon, for things that fade into it on their own. */
  get horizon(): THREE.Color {
    return this.sky.bottom;
  }

  setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) > 0.1) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Changes the paper and the inks for the stage (1/2/3 cycle). */
  setStageTheme(stage: number): void {
    const edition = editionOf(stage);
    this.sky.top.set(edition.sky);
    this.sky.bottom.set(edition.horizon);
    if (this.scene.fog instanceof THREE.Fog) {
      const target = computeTargetFog("plaza", stage, "tps");
      this.scene.fog.color.set(target.colorHex);
      this.sky.bottom.set(target.colorHex);
    }
    this.hemi.color.set(edition.hemiSky);
    this.hemi.groundColor.set(edition.hemiGround);
    this.sun.color.set(edition.sun);
    this.ink.setShade(edition.shade);
  }

  /** Smoothly updates camera-aware linear fog & sky horizon color to match the active biome and stage. */
  updateAtmosphere(
    biome: BiomeKind,
    stage: number,
    cameraMode: CameraMode,
    dt: number,
    enabled: boolean,
  ): void {
    this.dark += ((this.blackout ? 1 : 0) - this.dark) * (1 - Math.exp(-4 * Math.min(Math.max(dt, 0), 0.1)));
    this.hemi.intensity = HEMI_INTENSITY * (1 - 0.6 * this.dark);
    this.sun.intensity = SUN_INTENSITY * (1 - 0.8 * this.dark);
    const horizon = this.sky.bottom;
    if (!enabled) {
      this.scene.fog = null;
      horizon.set(editionOf(stage).horizon);
      return;
    }

    const target = computeTargetFog(biome, stage, cameraMode);
    this.targetFogColor.set(target.colorHex);
    if (this.blackout) {
      this.targetFogColor.lerp(BLACKOUT_FOG, 0.92);
      target.near *= 0.4;
      target.far *= 0.5;
    }

    if (!(this.scene.fog instanceof THREE.Fog)) {
      // Snap immediately when fog transitions false -> true so there is zero 1-frame pop
      this.scene.fog = new THREE.Fog(target.colorHex, target.near, target.far);
      horizon.copy(this.targetFogColor);
      return;
    }

    const alpha = 1 - Math.exp(-2.0 * Math.min(Math.max(dt, 0), 0.1));
    this.scene.fog.color.lerp(this.targetFogColor, alpha);
    this.scene.fog.near += (target.near - this.scene.fog.near) * alpha;
    this.scene.fog.far += (target.far - this.scene.fog.far) * alpha;
    horizon.lerp(this.targetFogColor, alpha);
  }

  /** Resets camera target and shake on world restart. */
  resetCamera(x = 0, z = 0): void {
    this.camTarget.set(x, 0.8, z);
    this.tpsInitialized = false;
    this.onPlayer = 0;
    this.impact.reset();
  }

  /** Isometric gameplay camera with smooth follow, subtle cursor aim-lead, shake, and tracking shadows. */
  updateGameCamera(playerX: number, playerZ: number, aimX: number, aimZ: number, dt: number): void {
    this.setFov(42);
    this.tpsInitialized = false;
    this.you.visible = true;
    this.you.position.set(playerX, 4 + Math.sin(performance.now() / 180) * 0.15, playerZ);
    const leadDx = aimX - playerX;
    const leadDz = aimZ - playerZ;
    const leadDist = Math.hypot(leadDx, leadDz);
    const clampedLead = Math.min(2.2, leadDist * 0.16);
    const lx = leadDist > 0.1 ? (leadDx / leadDist) * clampedLead : 0;
    const lz = leadDist > 0.1 ? (leadDz / leadDist) * clampedLead : 0;

    const alpha = 1 - Math.exp(-9 * dt);
    this.camTarget.x += (playerX + lx - this.camTarget.x) * alpha;
    this.camTarget.z += (playerZ + lz - this.camTarget.z) * alpha;

    this.camera.position.set(this.camTarget.x + 17, 23, this.camTarget.z + 17);
    this.camera.lookAt(this.camTarget.x, 0.8, this.camTarget.z);

    // Keep sky centered on camera & shadow frustum snapped cleanly around player
    this.sky.mesh.position.set(this.camTarget.x, 0, this.camTarget.z);
    const snapX = Math.round(playerX / 2) * 2;
    const snapZ = Math.round(playerZ / 2) * 2;
    this.sun.target.position.set(snapX, 0, snapZ);
    this.sun.position.set(snapX + 28, 26, snapZ - 18);
  }

  /** Elevated Risk-of-Rain-2 style semi-top-down 3rd-person camera behind & well above Șoșoacă. */
  updateTpsCamera(playerX: number, playerZ: number, yaw: number, pitch: number, dt: number, sprint = 0, room = Infinity, fallen = false): void {
    this.onPlayer += ((fallen ? 1 : 0) - this.onPlayer) * (1 - Math.exp(-5 * dt));
    this.sprintFov += (5 * sprint - this.sprintFov) * (1 - Math.exp(-8 * dt));
    this.setFov(56 + this.sprintFov);
    this.you.visible = false;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // Right vector F × Up = (-cos(yaw), 0, sin(yaw))
    const rx = -Math.cos(yaw);
    const rz = Math.sin(yaw);

    // With a house behind you the camera comes closer, quickly; it moves back slowly, so corners do not make it jump
    const free = Math.min(CAMERA_BACK, Math.max(CAMERA_CLOSEST, (room - 0.8) / Math.cos(pitch)));
    this.cameraBack += (free - this.cameraBack) * (1 - Math.exp(-(free < this.cameraBack ? 18 : 3.5) * dt));
    const dist = this.cameraBack;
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

    this.camera.position.copy(this.tpsCamPos);
    const ahead = 7.5 * (1 - this.onPlayer);
    const lookX = playerX + fx * ahead + rx * 0.2;
    const lookY = (1.4 - (pitch - 0.46) * 7.0) * (1 - this.onPlayer) + 0.8 * this.onPlayer;
    const lookZ = playerZ + fz * ahead + rz * 0.2;
    this.camera.lookAt(lookX, lookY, lookZ);

    this.sky.mesh.position.set(this.tpsCamPos.x, 0, this.tpsCamPos.z);
    const snapX = Math.round(playerX / 2) * 2;
    const snapZ = Math.round(playerZ / 2) * 2;
    this.sun.target.position.set(snapX, 0, snapZ);
    this.sun.position.set(snapX + 28, 26, snapZ - 18);
  }

  /** Opens a round window through whatever house stands between the camera and the player. */
  private openPeephole(playerX: number, playerZ: number): void {
    const spot = this.worldToScreen(playerX, 1.1 + raisedBy(playerX, playerZ), playerZ);
    const ratio = this.renderer.getPixelRatio();
    peephole[0] = spot.x * ratio;
    peephole[1] = (window.innerHeight - spot.y) * ratio;
    peephole[2] = PEEPHOLE * (window.innerHeight / 900) * ratio;
    peephole[3] = this.camera.position.distanceTo(new THREE.Vector3(playerX, 1.1, playerZ)) - 1.6;
  }

  /** The camera trembles only in the picture: you go on aiming with a steady hand. */
  render(playerX = 0, playerZ = 0): void {
    const { position, quaternion } = this.camera;
    const steady = [position.clone(), quaternion.clone()] as const;
    this.impact.apply(this.camera);
    this.camera.updateMatrixWorld();
    this.openPeephole(playerX, playerZ);
    this.ink.stamp = this.impact.stamp;
    this.ink.render(this.scene, this.camera);
    position.copy(steady[0]);
    quaternion.copy(steady[1]);
    this.camera.updateMatrixWorld();
  }

  /**
   * A photograph for the front page, in two inks and red: `sitter`, who stands or lies at (x, z), seen from `yaw` by somebody
   * with a camera held low, or over the heads of the others. `crowd` draws the horde again for other eyes: whoever stands in the
   * way is asked to step aside. A normal render has to follow in the same frame, and takes its place on the screen.
   */
  photograph(
    { x, z, yaw, far, lying }: { x: number; z: number; yaw: number; far: number; lying: boolean },
    sitter: THREE.Object3D,
    crowd: (sees: (x: number, z: number) => boolean) => void,
  ): HTMLCanvasElement | null {
    const el = this.renderer.domElement;
    const page = document.createElement("canvas");
    const c = page.getContext("2d");
    if (!c || el.width < 8 || el.height < 8) return null;
    const ground = raisedBy(x, z);
    const nx = Math.sin(yaw);
    const nz = Math.cos(yaw);
    const { press } = this;
    press.aspect = el.width / el.height;
    press.position.set(x + nx * far, ground + (lying ? 3.4 : 1.3), z + nz * far);
    press.lookAt(x, ground + (lying ? 0.4 : 1.75), z);
    press.updateProjectionMatrix();
    press.updateMatrixWorld();
    const view = new THREE.Frustum().setFromProjectionMatrix(this.view.multiplyMatrices(press.projectionMatrix, press.matrixWorldInverse));
    const wide = lying ? 1.7 : 1.1;
    crowd((ex, ez) => {
      const along = (ex - x) * nx + (ez - z) * nz;
      const aside = Math.abs((ex - x) * nz - (ez - z) * nx);
      if (along > -0.7 && along < far + 1 && aside < wide * (1 - (0.5 * Math.max(0, along)) / far)) return false;
      this.somebody.center.set(ex, 1.5 + raisedBy(ex, ez), ez);
      return view.intersectsSphere(this.somebody);
    });
    const away = [this.reticle, this.you].filter((o) => o.visible);
    for (const o of away) o.visible = false;
    const dressed = inRedInk(sitter);
    peephole[2] = 0;
    this.ink.stamp = 1;
    this.ink.render(this.scene, press);
    dressed();
    for (const o of away) o.visible = true;
    crowd(this.sees);
    // The middle of it, upright, like the frame on the page
    page.height = Math.min(900, el.height);
    page.width = Math.round(page.height * 1.5);
    const w = (el.height * page.width) / page.height;
    c.drawImage(el, (el.width - w) / 2, 0, w, el.height, 0, 0, page.width, page.height);
    return page;
  }
}
