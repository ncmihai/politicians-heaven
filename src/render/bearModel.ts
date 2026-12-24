import * as THREE from "three";
import type { EnemyState } from "../game/types";
import { figure, makeTextSprite, SHARED_GEO, SHARED_MAT } from "./materials";

export interface BearRig {
  kind: "bear";
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legs: THREE.Mesh[];
  eyes: THREE.Mesh[];
  callout: THREE.Sprite;
  bodyMeshes: THREE.Mesh[];
  flashing: boolean;
  aggroVisual: boolean;
}

const FUR_MAT = figure("#5d3b26");
const SNOUT_MAT = figure("#8c6244");
const NOSE_MAT = figure("#1f1714");
const CLAW_MAT = figure("#d8ccb8");
const EYE_CALM_MAT = figure("#1d1a20");
const EYE_AGGRO_MAT = figure("#ffae33", { emissive: "#ff6b1a", emissiveIntensity: 0.9 });
const CORRUPTED_MAT = figure("#5db846", { emissive: "#2f6b20", emissiveIntensity: 0.35 });

function meshPart(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  castShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = castShadow;
  return m;
}

/** Stylized toon Carpathian Brown Bear that scavenges mountain dumpsters until provoked. */
export function createBearRig(): BearRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const bodyMeshes: THREE.Mesh[] = [];
  const legs: THREE.Mesh[] = [];
  const eyes: THREE.Mesh[] = [];

  // Shadow blob
  const shadow = new THREE.Mesh(SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  shadow.scale.setScalar(0.95);
  root.add(shadow);

  // Chunky quadruped bear torso + lighter belly patch + stubby tail
  const torso = meshPart(SHARED_GEO.sphereLow, FUR_MAT, 0, 0.72, 0, 0.56, 0.48, 0.82);
  body.add(torso);
  bodyMeshes.push(torso);

  const shoulders = meshPart(SHARED_GEO.sphereLow, FUR_MAT, 0, 0.84, 0.36, 0.5, 0.44, 0.42);
  body.add(shoulders);
  bodyMeshes.push(shoulders);

  const belly = meshPart(SHARED_GEO.sphereLow, SNOUT_MAT, 0, 0.56, 0.05, 0.42, 0.3, 0.62, false);
  body.add(belly);

  const tail = meshPart(SHARED_GEO.sphereLow, FUR_MAT, 0, 0.74, -0.78, 0.16, 0.15, 0.16, false);
  body.add(tail);
  bodyMeshes.push(tail);

  // 4 stout legs with pale claws
  const legCoords: [number, number][] = [
    [-0.32, 0.44],
    [0.32, 0.44],
    [-0.32, -0.44],
    [0.32, -0.44],
  ];
  for (const [lx, lz] of legCoords) {
    const leg = meshPart(SHARED_GEO.cylinder8, FUR_MAT, lx, 0.32, lz, 0.17, 0.62, 0.17);
    body.add(leg);
    legs.push(leg);
    bodyMeshes.push(leg);
    body.add(meshPart(SHARED_GEO.box, CLAW_MAT, lx, 0.06, lz + 0.12, 0.18, 0.07, 0.1, false));
  }

  // Articulated bear head (bobs into dumpster while foraging, rears up when aggro)
  const head = new THREE.Group();
  head.position.set(0, 0.94, 0.74);
  body.add(head);

  const cranium = meshPart(SHARED_GEO.sphereLow, FUR_MAT, 0, 0, 0, 0.38, 0.35, 0.38);
  head.add(cranium);
  bodyMeshes.push(cranium);

  // Snout + dark nose
  head.add(meshPart(SHARED_GEO.sphereLow, SNOUT_MAT, 0, -0.07, 0.3, 0.2, 0.16, 0.22, false));
  head.add(meshPart(SHARED_GEO.sphereLow, NOSE_MAT, 0, -0.02, 0.47, 0.085, 0.065, 0.065, false));

  // Round ears + eyes
  for (const side of [-1, 1]) {
    const ear = meshPart(SHARED_GEO.sphereLow, FUR_MAT, side * 0.26, 0.28, -0.04, 0.12, 0.12, 0.08, false);
    head.add(ear);
    bodyMeshes.push(ear);

    const eye = meshPart(SHARED_GEO.sphereLow, EYE_CALM_MAT, side * 0.15, 0.08, 0.31, 0.052, 0.052, 0.052, false);
    head.add(eye);
    eyes.push(eye);
  }

  // Roar callout sprite shown briefly on idle -> aggro
  const callout = makeTextSprite("MORR!", "#ff9e44", "#2b121a");
  callout.position.set(0, 2.35, 0);
  callout.scale.set(2.3, 0.58, 1);
  callout.visible = false;
  root.add(callout);

  return {
    kind: "bear",
    root,
    body,
    head,
    legs,
    eyes,
    callout,
    bodyMeshes,
    flashing: false,
    aggroVisual: false,
  };
}

export function updateBearRig(rig: BearRig, enemy: EnemyState, elapsed: number): void {
  rig.root.position.set(enemy.x, 0, enemy.z);
  rig.root.rotation.y = enemy.yaw;
  rig.root.scale.setScalar(enemy.scale);

  const aggro = enemy.territorialState === "aggro";
  const speed = Math.hypot(enemy.vx, enemy.vz);

  if (aggro) {
    // Rearing charge gait
    const stride = Math.sin(elapsed * 13 + enemy.id);
    rig.body.position.y = Math.abs(stride) * 0.12;
    rig.body.rotation.x = -0.14 + Math.sin(elapsed * 9 + enemy.id) * 0.06;
    rig.head.rotation.x = -0.12;
    for (let i = 0; i < rig.legs.length; i++) {
      rig.legs[i]!.rotation.x = (i % 2 === 0 ? stride : -stride) * 0.55;
    }
  } else if (speed > 0.4) {
    // Calm walk back to dumpster
    const stride = Math.sin(elapsed * 7 + enemy.id);
    rig.body.position.y = Math.abs(stride) * 0.05;
    rig.body.rotation.x = 0;
    rig.head.rotation.x = 0.08;
    for (let i = 0; i < rig.legs.length; i++) {
      rig.legs[i]!.rotation.x = (i % 2 === 0 ? stride : -stride) * 0.35;
    }
  } else {
    // Idle foraging / munching near the dumpster
    rig.body.position.y = 0;
    rig.body.rotation.x = 0.18;
    rig.head.rotation.x = 0.34 + Math.sin(elapsed * 4.2 + enemy.id) * 0.16;
    for (let i = 0; i < rig.legs.length; i++) {
      rig.legs[i]!.rotation.x = 0;
    }
  }

  if (aggro !== rig.aggroVisual) {
    rig.aggroVisual = aggro;
    const eyeMat = aggro ? EYE_AGGRO_MAT : EYE_CALM_MAT;
    for (let i = 0; i < rig.eyes.length; i++) rig.eyes[i]!.material = eyeMat;
  }

  rig.callout.visible = enemy.calloutTimer > 0;
  if (rig.callout.visible) {
    const pulse = 1 + Math.sin(elapsed * 18) * 0.07;
    rig.callout.scale.set(2.3 * pulse, 0.58 * pulse, 1);
  }

  const wantFlash = enemy.hitFlashTimer > 0;
  const wantCorrupt = !wantFlash && enemy.corruptedTimer > 0;
  const targetMat = wantFlash ? SHARED_MAT.hitFlash : wantCorrupt ? CORRUPTED_MAT : FUR_MAT;
  if (wantFlash !== rig.flashing || rig.bodyMeshes[0]!.material !== targetMat) {
    rig.flashing = wantFlash;
    for (let i = 0; i < rig.bodyMeshes.length; i++) {
      rig.bodyMeshes[i]!.material = targetMat;
    }
  }
}

export function disposeBearRig(rig: BearRig): void {
  const mat = rig.callout.material as THREE.SpriteMaterial;
  mat.map?.dispose();
  mat.dispose();
}
