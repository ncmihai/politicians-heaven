import * as THREE from "three";
import type { EnemyState } from "../game/types";
import { bossFlash } from "./bossModels";
import { SHARED_GEO, SHARED_MAT, figure } from "./materials";
import { INK } from "./palette";

export interface BmwRig {
  kind: "smecher";
  root: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Mesh[];
  speakers: THREE.Mesh[];
  driver: THREE.Group;
  neon: THREE.Mesh;
  bodyMeshes: THREE.Mesh[];
  flashing: boolean;
}

const PAINT = figure("#f7f5ee");
const TINT = figure("#1b2154");
const TRACKSUIT = figure("#2f9e6e");
const SKIN = figure("#efc2a6");
const LIGHTS = new THREE.MeshBasicMaterial({ color: "#fff4c2" });
const BRAKES = new THREE.MeshBasicMaterial({ color: INK.red });
const NEON = new THREE.MeshBasicMaterial({ color: INK.blue, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });

/** A white BMW, lowered, with neon underneath, a wing, speakers in the boot, and its owner standing through the roof. */
export function createBmwRig(): BmwRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, shadow = true): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = shadow;
    parent.add(m);
    return m;
  };
  const box = SHARED_GEO.box;

  const neon = add(root, SHARED_GEO.shadowDisc, NEON, 0, 0.1, 0, 0.95, 1.6, 1, false);
  neon.rotation.x = -Math.PI / 2;
  const blob = add(root, SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob, 0, 0.05, 0, 1, 1.7, 1, false);
  blob.rotation.x = -Math.PI / 2;

  const bodyMeshes = [
    add(body, box, PAINT, 0, 0.4, 0, 1.24, 0.36, 2.9),
    add(body, box, PAINT, 0, 0.76, -0.2, 1.06, 0.14, 1.4),
    add(body, box, PAINT, 0, 0.95, -0.25, 0.98, 0.08, 1.05),
  ];
  add(body, box, TINT, 0, 0.78, -0.2, 1.08, 0.26, 1.42, false);
  // The kidneys, the angel eyes, the wing
  for (const s of [-1, 1]) {
    add(body, box, TINT, s * 0.13, 0.42, 1.46, 0.2, 0.2, 0.04, false);
    add(body, box, LIGHTS, s * 0.44, 0.45, 1.46, 0.26, 0.12, 0.05, false);
    add(body, box, BRAKES, s * 0.44, 0.48, -1.46, 0.3, 0.1, 0.05, false);
    add(body, box, TINT, s * 0.48, 0.74, -1.34, 0.06, 0.3, 0.1);
    for (const e of [-0.12, 0.12]) {
      const pipe = add(body, SHARED_GEO.cylinder8, SHARED_MAT.goldTrim, s * 0.36 + e, 0.24, -1.48, 0.06, 0.16, 0.06, false);
      pipe.rotation.x = Math.PI / 2;
    }
  }
  add(body, box, PAINT, 0, 0.9, -1.36, 1.24, 0.05, 0.3);
  const wheels = [-1, 1].flatMap((sx) => [-0.92, 0.92].map((z) => {
    const w = add(body, SHARED_GEO.cylinder8, SHARED_MAT.tire, sx * 0.62, 0.26, z, 0.27, 0.2, 0.27);
    w.rotation.z = Math.PI / 2;
    const rim = add(body, SHARED_GEO.cylinder8, SHARED_MAT.goldTrim, sx * 0.7, 0.26, z, 0.15, 0.08, 0.15, false);
    rim.rotation.z = Math.PI / 2;
    return w;
  }));
  const speakers = [-0.3, 0.3].map((x) => {
    const s = add(body, SHARED_GEO.cylinder8, TINT, x, 0.86, -1.02, 0.24, 0.16, 0.24, false);
    add(body, SHARED_GEO.cylinder8, SHARED_MAT.goldTrim, x, 0.95, -1.02, 0.1, 0.06, 0.1, false);
    return s;
  });

  const driver = new THREE.Group();
  driver.position.set(0, 0.95, -0.1);
  bodyMeshes.push(add(driver, box, TRACKSUIT, 0, 0.3, 0, 0.42, 0.5, 0.28));
  add(driver, box, SHARED_MAT.white, 0.16, 0.3, 0.145, 0.05, 0.5, 0.01, false);
  add(driver, SHARED_GEO.torus, SHARED_MAT.goldTrim, 0, 0.5, 0.1, 0.13, 0.15, 0.1, false).rotation.x = -0.4;
  add(driver, SHARED_GEO.sphereLow, SKIN, 0, 0.74, 0.02, 0.2, 0.21, 0.19);
  add(driver, box, TINT, 0, 0.77, 0.17, 0.32, 0.08, 0.05, false);
  add(driver, box, SHARED_MAT.white, 0, 0.92, 0, 0.32, 0.1, 0.32, false);
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * 0.26, 0.46, 0);
    arm.rotation.z = s * 2.3;
    add(arm, SHARED_GEO.cylinder8, TRACKSUIT, 0, -0.2, 0, 0.07, 0.4, 0.07);
    add(arm, SHARED_GEO.sphereLow, SKIN, 0, -0.42, 0, 0.08, 0.08, 0.08, false);
    driver.add(arm);
  }
  body.add(driver);
  return { kind: "smecher", root, body, wheels, speakers, driver, neon, bodyMeshes, flashing: false };
}

export function updateBmwRig(rig: BmwRig, e: EnemyState, elapsed: number): void {
  const revving = e.bossChargeTelegraph > 0;
  const driving = e.bossChargeTimer > 0;
  const stuck = e.stunTimer > 0.5;
  rig.root.position.set(e.x, 0, e.z);
  rig.root.rotation.y = e.yaw;
  rig.root.scale.setScalar(e.scale);
  // The nose goes up when he floors it, and into the pillar when he misses
  rig.body.rotation.x = stuck ? 0.16 : driving ? -0.06 : revving ? 0.05 : 0;
  rig.body.position.x = revving ? Math.sin(elapsed * 60) * 0.03 : 0;
  rig.body.position.y = Math.abs(Math.sin(elapsed * 6.4)) * 0.04;
  for (const w of rig.wheels) w.rotation.x = elapsed * (driving || revving ? 40 : 9);
  const beat = Math.max(0, Math.sin(elapsed * 12.8));
  for (const s of rig.speakers) s.scale.set(0.24 + beat * 0.05, 0.16, 0.24 + beat * 0.05);
  rig.driver.position.y = stuck ? 0.7 : 0.95 + Math.abs(Math.sin(elapsed * 6.4)) * 0.08;
  rig.driver.rotation.z = stuck ? Math.sin(elapsed * 5) * 0.2 : Math.sin(elapsed * 6.4) * 0.12;
  (rig.neon.material as THREE.MeshBasicMaterial).opacity = 0.4 + beat * 0.3;
  const flash = bossFlash(e, elapsed);
  if (flash !== rig.flashing) {
    rig.flashing = flash;
    rig.bodyMeshes.forEach((m, i) => (m.material = flash ? SHARED_MAT.hitFlash : i < 3 ? PAINT : TRACKSUIT));
  }
}
