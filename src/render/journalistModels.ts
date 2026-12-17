import * as THREE from "three";
import type { EnemyState } from "../game/types";
import { SHARED_GEO, SHARED_MAT, toon } from "./materials";

export type JournalistKind = "reporter" | "paparazzi" | "anchor" | "cameraman" | "editor";

export interface JournalistRig {
  kind: JournalistKind;
  root: THREE.Group;
  body: THREE.Group;
  arms: THREE.Group[];
  legs: THREE.Mesh[];
  crown?: THREE.Group;
  bodyMeshes: THREE.Mesh[];
  baseCoatMat: THREE.Material;
  flashing: boolean;
  phaseOffset: number;
}

const SKIN_MAT = toon("#efc2a6");
const HAIR_DARK = toon("#26222c");
const HAIR_GREY = toon("#a7adb8");
const PRESS_RED = toon("#e63946", { emissive: "#b81d29", emissiveIntensity: 0.4 });
const CAMERA_METAL = toon("#2b303a");
const FLASH_GLOW = new THREE.MeshBasicMaterial({ color: "#ffffff" });
const REC_GLOW = new THREE.MeshBasicMaterial({ color: "#ff2a2a" });
const CORRUPTED_MAT = toon("#5db846", { emissive: "#2f6b20", emissiveIntensity: 0.35 });
const EDITOR_AURA_MAT = new THREE.MeshBasicMaterial({
  color: "#ffd166",
  transparent: true,
  opacity: 0.72,
  side: THREE.DoubleSide,
  depthWrite: false,
});

const COAT_MATS: Record<JournalistKind, THREE.MeshToonMaterial> = {
  reporter: toon("#c9ad82"),
  paparazzi: toon("#2b2d42"),
  anchor: toon("#1d3557"),
  cameraman: toon("#3d405b"),
  editor: toon("#6d1a36"),
};

function part(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  castShadow = false,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = castShadow;
  return m;
}

/** Horde-optimized low-poly toon figurines for all 5 Journalist enemy archetypes (zero new GPU buffers per spawn). */
export function createJournalistRig(kind: JournalistKind): JournalistRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const arms: THREE.Group[] = [];
  const legs: THREE.Mesh[] = [];
  const bodyMeshes: THREE.Mesh[] = [];
  const coatMat = COAT_MATS[kind];
  const castShadow = kind === "editor" || kind === "anchor";

  // Ground blob + elite gold aura for Redactor-Șef
  const blob = new THREE.Mesh(SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.04;
  blob.scale.setScalar(kind === "editor" ? 0.95 : 0.65);
  root.add(blob);

  if (kind === "editor") {
    const aura = new THREE.Mesh(SHARED_GEO.ring, EDITOR_AURA_MAT);
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.06;
    aura.scale.setScalar(1.15);
    root.add(aura);
  }

  // Legs
  for (const sx of [-0.18, 0.18]) {
    const leg = part(SHARED_GEO.cylinder8, SHARED_MAT.darkTrim, sx, 0.34, 0, 0.12, 0.64, 0.12, castShadow);
    body.add(leg);
    legs.push(leg);
  }

  // Torso (broader for anchor & editor)
  const torsoW = kind === "anchor" || kind === "editor" ? 0.68 : 0.54;
  const torso = part(SHARED_GEO.box, coatMat, 0, 0.96, 0, torsoW, 0.72, 0.36, castShadow);
  body.add(torso);
  bodyMeshes.push(torso);

  // Shirt & press lanyard/tie detail
  body.add(part(SHARED_GEO.box, SHARED_MAT.white, 0, 1.06, 0.19, 0.2, 0.42, 0.04));
  body.add(part(SHARED_GEO.box, kind === "anchor" || kind === "editor" ? SHARED_MAT.goldTrim : PRESS_RED, 0, 1.02, 0.21, 0.09, 0.32, 0.04));

  // Head + eyes + hair/cap
  const head = part(SHARED_GEO.sphereLow, SKIN_MAT, 0, 1.56, 0.02, 0.28, 0.29, 0.27, castShadow);
  body.add(head);
  for (const sx of [-0.09, 0.09]) {
    body.add(part(SHARED_GEO.sphereLow, SHARED_MAT.dark, sx, 1.58, 0.26, 0.04, 0.04, 0.04));
  }
  if (kind === "paparazzi") {
    // Hood + baseball cap visor
    body.add(part(SHARED_GEO.sphereLow, coatMat, 0, 1.66, -0.04, 0.3, 0.2, 0.28));
    body.add(part(SHARED_GEO.box, SHARED_MAT.darkTrim, 0, 1.68, 0.22, 0.28, 0.06, 0.22));
  } else {
    body.add(part(SHARED_GEO.sphereLow, kind === "editor" ? HAIR_GREY : HAIR_DARK, 0, 1.72, -0.03, 0.28, 0.15, 0.26));
  }

  // Arms + signature press gear per archetype
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * (torsoW * 0.5 + 0.1), 1.18, 0.02);
    const sleeve = part(SHARED_GEO.cylinder8, coatMat, 0, -0.22, 0.08, 0.1, 0.46, 0.1, castShadow);
    sleeve.rotation.x = -0.35;
    arm.add(sleeve);
    bodyMeshes.push(sleeve);
    body.add(arm);
    arms.push(arm);
  }

  let crown: THREE.Group | undefined;

  if (kind === "reporter") {
    // Outstretched right arm holding black mic with bright red press foam cube
    const micArm = arms[1]!;
    micArm.rotation.x = -0.85;
    micArm.add(part(SHARED_GEO.cylinder8, CAMERA_METAL, 0, -0.45, 0.22, 0.04, 0.32, 0.04));
    micArm.add(part(SHARED_GEO.box, PRESS_RED, 0, -0.52, 0.35, 0.18, 0.18, 0.18));
  } else if (kind === "paparazzi") {
    // Chunky DSLR camera + glowing white flash ring held at chest/face
    const cam = new THREE.Group();
    cam.position.set(0, 1.24, 0.36);
    cam.add(part(SHARED_GEO.box, CAMERA_METAL, 0, 0, 0, 0.36, 0.24, 0.22));
    const lens = part(SHARED_GEO.cylinder8, SHARED_MAT.darkTrim, 0, 0, 0.18, 0.1, 0.24, 0.1);
    lens.rotation.x = Math.PI / 2;
    cam.add(lens);
    cam.add(part(SHARED_GEO.box, FLASH_GLOW, 0, 0.16, 0.06, 0.2, 0.1, 0.08));
    body.add(cam);
  } else if (kind === "anchor") {
    // Heavy studio podium shield carried in front with glowing LIVE bar
    const podium = new THREE.Group();
    podium.position.set(0, 0.88, 0.42);
    podium.add(part(SHARED_GEO.box, toon("#2b3c58"), 0, 0, 0, 0.92, 0.78, 0.22, castShadow));
    podium.add(part(SHARED_GEO.box, SHARED_MAT.goldTrim, 0, 0.42, 0, 0.98, 0.1, 0.32));
    podium.add(part(SHARED_GEO.box, PRESS_RED, 0, 0.15, 0.13, 0.56, 0.16, 0.04));
    body.add(podium);
  } else if (kind === "cameraman") {
    // Heavy shoulder-mounted ENG TV camera + glowing red REC tally light
    const rigCam = new THREE.Group();
    rigCam.position.set(0.36, 1.48, 0.16);
    rigCam.add(part(SHARED_GEO.box, CAMERA_METAL, 0, 0, 0, 0.28, 0.3, 0.72, castShadow));
    const lens = part(SHARED_GEO.cylinder8, SHARED_MAT.darkTrim, 0, 0, 0.46, 0.11, 0.26, 0.11);
    lens.rotation.x = Math.PI / 2;
    rigCam.add(lens);
    rigCam.add(part(SHARED_GEO.sphereLow, REC_GLOW, 0, 0.2, 0.28, 0.065, 0.065, 0.065));
    body.add(rigCam);
  } else if (kind === "editor") {
    // Dual boom mics + spinning golden press crown ring above head
    for (const side of [-1, 1]) {
      const a = arms[side < 0 ? 0 : 1]!;
      a.rotation.x = -0.75;
      a.add(part(SHARED_GEO.cylinder8, CAMERA_METAL, 0, -0.46, 0.25, 0.045, 0.42, 0.045));
      a.add(part(SHARED_GEO.box, SHARED_MAT.goldTrim, 0, -0.55, 0.44, 0.2, 0.2, 0.2));
    }
    crown = new THREE.Group();
    crown.position.set(0, 2.02, 0);
    const ring = new THREE.Mesh(SHARED_GEO.torus, SHARED_MAT.goldTrim);
    ring.rotation.x = Math.PI / 2;
    ring.scale.set(0.36, 0.36, 0.24);
    crown.add(ring);
    body.add(crown);
  }

  return {
    kind,
    root,
    body,
    arms,
    legs,
    crown,
    bodyMeshes,
    baseCoatMat: coatMat,
    flashing: false,
    phaseOffset: Math.random() * Math.PI * 2,
  };
}

export function updateJournalistRig(rig: JournalistRig, enemy: EnemyState, elapsed: number): void {
  rig.root.position.set(enemy.x, 0, enemy.z);
  rig.root.rotation.y = enemy.yaw;
  rig.root.scale.setScalar(enemy.scale);

  const strideRate = rig.kind === "paparazzi" ? 14 : rig.kind === "anchor" ? 7 : 10;
  const phase = elapsed * strideRate + rig.phaseOffset;
  const swing = Math.sin(phase);
  rig.body.position.y = Math.abs(swing) * 0.09;
  rig.legs[0]!.rotation.x = swing * 0.45;
  rig.legs[1]!.rotation.x = -swing * 0.45;

  if (rig.kind === "reporter") {
    rig.arms[1]!.rotation.x = -0.85 + Math.sin(elapsed * 8 + rig.phaseOffset) * 0.18;
  } else if (rig.crown) {
    rig.crown.rotation.y = elapsed * 2.5;
  }

  const wantFlash = enemy.hitFlashTimer > 0;
  const wantCorrupt = !wantFlash && enemy.corruptedTimer > 0;
  const targetMat = wantFlash ? SHARED_MAT.hitFlash : wantCorrupt ? CORRUPTED_MAT : rig.baseCoatMat;
  if (wantFlash !== rig.flashing || rig.bodyMeshes[0]!.material !== targetMat) {
    rig.flashing = wantFlash;
    for (let i = 0; i < rig.bodyMeshes.length; i++) {
      rig.bodyMeshes[i]!.material = targetMat;
    }
  }
}
