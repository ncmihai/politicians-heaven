import * as THREE from "three";
import type { EnemyState } from "../game/types";
import { figure, SHARED_GEO, SHARED_MAT } from "./materials";

export type BossRigKind = "mediaBoss" | "justiceBoss";

export interface BossRig {
  kind: BossRigKind;
  root: THREE.Group;
  body: THREE.Group;
  spinner?: THREE.Group; // camera on the roof of mediaBoss / gavel arm on justiceBoss
  /** The three antennas of mediaBoss, and the lens that lights up while it films. */
  antennas?: THREE.Group[];
  lens?: THREE.Mesh;
  beaconA?: THREE.Mesh;
  beaconB?: THREE.Mesh;
  beaconAMat?: THREE.MeshBasicMaterial;
  beaconBMat?: THREE.MeshBasicMaterial;
  bodyMeshes: THREE.Mesh[];
  baseBodyMat: THREE.Material;
  flashing: boolean;
}

const VAN_NAVY = figure("#2a3a9c");
const VAN_STRIPE = figure("#e63946", { emissive: "#b81d29", emissiveIntensity: 0.35 });
const JUDGE_MARBLE = figure("#1b2670");
const JUDGE_GOLD = figure("#ffd23f", { emissive: "#c98a10", emissiveIntensity: 0.4 });
const GAVEL_GLOW = figure("#fff6e2");
/** Where the boss stands. Navy, because red on the ground always means a hit is coming. */
const AURA_MAT = new THREE.MeshBasicMaterial({
  color: "#1b2670",
  transparent: true,
  opacity: 0.6,
  side: THREE.DoubleSide,
  depthWrite: false,
});

function boxPart(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  castShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(SHARED_GEO.box, mat);
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = castShadow;
  parent.add(m);
  return m;
}

/** Carul de Reportaj and Instanța Supremă. */
export function createBossRig(kind: BossRigKind): BossRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const bodyMeshes: THREE.Mesh[] = [];

  const blob = new THREE.Mesh(SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.04;
  blob.scale.setScalar(1.05);
  root.add(blob);

  const aura = new THREE.Mesh(SHARED_GEO.ring, AURA_MAT);
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.12;
  aura.scale.setScalar(1.28);
  root.add(aura);

  if (kind === "mediaBoss") {
    // Armored TV Broadcast Van ("Carul de Reportaj Breaking News")
    const hull = boxPart(body, VAN_NAVY, 0, 0.72, -0.08, 1.12, 0.82, 1.65);
    const cab = boxPart(body, VAN_NAVY, 0, 0.62, 0.85, 1.04, 0.62, 0.56);
    bodyMeshes.push(hull, cab);

    // Breaking News crimson stripes + windshield + glowing studio headlights
    boxPart(body, VAN_STRIPE, 0, 0.62, -0.08, 1.15, 0.22, 1.56, false);
    boxPart(body, SHARED_MAT.windshield, 0, 0.72, 1.14, 0.88, 0.34, 0.06, false);
    for (const sx of [-0.36, 0.36]) {
      boxPart(body, SHARED_MAT.headlight, sx, 0.44, 1.15, 0.22, 0.14, 0.06, false);
    }
    // 4 heavy wheels
    for (const sx of [-0.58, 0.58]) {
      for (const sz of [-0.58, 0.62]) {
        const w = new THREE.Mesh(SHARED_GEO.cylinder8, SHARED_MAT.tire);
        w.position.set(sx, 0.24, sz);
        w.rotation.z = Math.PI / 2;
        w.scale.set(0.24, 0.18, 0.24);
        w.castShadow = true;
        body.add(w);
      }
    }

    // The camera on the roof turns with the light, between three antennas that can be snapped off
    const spinner = new THREE.Group();
    spinner.position.set(0, 1.22, 0.12);
    const mast = new THREE.Mesh(SHARED_GEO.cylinder8, SHARED_MAT.darkTrim);
    mast.position.y = 0.1;
    mast.scale.set(0.09, 0.22, 0.09);
    spinner.add(mast);
    boxPart(spinner, SHARED_MAT.dark, 0, 0.34, -0.04, 0.36, 0.32, 0.58);
    const lens = new THREE.Mesh(SHARED_GEO.cylinder, new THREE.MeshBasicMaterial({ color: "#fff3bd" }));
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.34, 0.3);
    lens.scale.set(0.15, 0.12, 0.15);
    spinner.add(lens);
    body.add(spinner);
    const antennas = ([[-0.42, -0.72], [0.42, -0.72], [0, -0.42]] as const).map(([x, z], i) => {
      const antenna = new THREE.Group();
      antenna.position.set(x, 1.13, z);
      const tall = i === 2 ? 1.05 : 0.78;
      const pole = new THREE.Mesh(SHARED_GEO.cylinder8, SHARED_MAT.darkTrim);
      pole.position.y = tall / 2;
      pole.scale.set(0.035, tall, 0.035);
      const dish = new THREE.Mesh(SHARED_GEO.cone, SHARED_MAT.white);
      dish.position.set(0, tall, 0.06);
      dish.rotation.x = -Math.PI * 0.4;
      dish.scale.set(0.24, 0.15, 0.24);
      dish.castShadow = true;
      const tip = new THREE.Mesh(SHARED_GEO.sphereLow, VAN_STRIPE);
      tip.position.set(0, tall + 0.06, 0.2);
      tip.scale.setScalar(0.06);
      antenna.add(pole, dish, tip);
      body.add(antenna);
      return antenna;
    });

    const beaconAMat = new THREE.MeshBasicMaterial({ color: "#ff2e3a" });
    const beaconBMat = new THREE.MeshBasicMaterial({ color: "#38a3ff" });
    const beaconA = boxPart(body, beaconAMat, -0.32, 1.22, 0.65, 0.2, 0.14, 0.18, false);
    const beaconB = boxPart(body, beaconBMat, 0.32, 1.22, 0.65, 0.2, 0.14, 0.18, false);

    return {
      kind,
      root,
      body,
      spinner,
      antennas,
      lens,
      beaconA,
      beaconB,
      beaconAMat,
      beaconBMat,
      bodyMeshes,
      baseBodyMat: VAN_NAVY,
      flashing: false,
    };
  }

  // Instanța Supremă (Dark-marble & gold Judge Titan with scales & colossal glowing gavel)
  const robe = new THREE.Mesh(SHARED_GEO.cone, JUDGE_MARBLE);
  robe.position.set(0, 0.92, 0);
  robe.scale.set(0.68, 1.48, 0.68);
  robe.castShadow = true;
  body.add(robe);
  bodyMeshes.push(robe);

  const shoulders = boxPart(body, JUDGE_MARBLE, 0, 1.48, 0, 1.12, 0.34, 0.56);
  bodyMeshes.push(shoulders);
  boxPart(body, SHARED_MAT.white, 0, 1.36, 0.28, 0.28, 0.44, 0.08, false); // judicial jabot collar

  // Blindfolded golden-crowned head
  const helm = new THREE.Mesh(SHARED_GEO.sphereLow, JUDGE_MARBLE);
  helm.position.set(0, 1.92, 0);
  helm.scale.set(0.38, 0.4, 0.36);
  helm.castShadow = true;
  body.add(helm);
  bodyMeshes.push(helm);
  boxPart(body, JUDGE_GOLD, 0, 1.94, 0.3, 0.46, 0.13, 0.14, false); // blindfold band
  const crown = new THREE.Mesh(SHARED_GEO.torus, JUDGE_GOLD);
  crown.rotation.x = Math.PI / 2;
  crown.position.set(0, 2.26, 0);
  crown.scale.set(0.36, 0.36, 0.24);
  body.add(crown);

  // Balanced golden scales floating on shoulders
  const beam = boxPart(body, JUDGE_GOLD, 0, 2.18, -0.35, 1.45, 0.07, 0.07, false);
  void beam;
  for (const sx of [-0.66, 0.66]) {
    const pan = new THREE.Mesh(SHARED_GEO.cylinder8, JUDGE_GOLD);
    pan.position.set(sx, 1.88, -0.35);
    pan.scale.set(0.24, 0.08, 0.24);
    body.add(pan);
  }

  // Colossal glowing judicial gavel held in right hand (slams forward during charge!)
  const spinner = new THREE.Group();
  spinner.position.set(0.68, 1.42, 0.18);
  const handle = new THREE.Mesh(SHARED_GEO.cylinder8, JUDGE_GOLD);
  handle.position.set(0, 0.25, 0.35);
  handle.rotation.x = Math.PI * 0.35;
  handle.scale.set(0.08, 1.15, 0.08);
  spinner.add(handle);
  const headCyl = new THREE.Mesh(SHARED_GEO.cylinder8, GAVEL_GLOW);
  headCyl.position.set(0, 0.56, 0.72);
  headCyl.rotation.z = Math.PI / 2;
  headCyl.scale.set(0.26, 0.78, 0.26);
  headCyl.castShadow = true;
  spinner.add(headCyl);
  body.add(spinner);

  return {
    kind,
    root,
    body,
    spinner,
    bodyMeshes,
    baseBodyMat: JUDGE_MARBLE,
    flashing: false,
  };
}

/** A boss is hit all the time: flashing on every hit would keep it white for the whole fight. */
export function bossFlash(enemy: EnemyState, elapsed: number): boolean {
  return enemy.hitFlashTimer > 0 && (elapsed * 2.5) % 1 < 0.12;
}

export function updateBossRig(rig: BossRig, enemy: EnemyState, elapsed: number): void {
  rig.root.position.set(enemy.x, 0, enemy.z);
  rig.root.rotation.y = enemy.yaw;
  rig.root.scale.setScalar(enemy.scale);

  if (rig.kind === "mediaBoss") {
    rig.body.position.y = enemy.stunTimer > 0 ? 0 : Math.abs(Math.sin(elapsed * 8)) * 0.06;
    const van = enemy.van;
    const onAir = Boolean(van && van.antennas > 0 && van.offAir <= 0 && enemy.stunTimer <= 0);
    if (rig.spinner) rig.spinner.rotation.y = van ? van.beam - enemy.yaw : 0;
    if (rig.lens) (rig.lens.material as THREE.MeshBasicMaterial).color.set(onAir ? "#fff3bd" : "#3b3b52");
    rig.antennas?.forEach((antenna, i) => {
      // A snapped one hangs over the edge until it is repaired
      const up = !van || i < van.antennas;
      antenna.rotation.z = up ? Math.sin(elapsed * 9 + i * 2) * 0.05 : i === 0 ? 1.7 : -1.7;
    });
    if (rig.beaconAMat && rig.beaconBMat) {
      const flip = onAir && Math.sin(elapsed * 14) > 0;
      rig.beaconAMat.color.set(flip ? "#ff2e3a" : "#441016");
      rig.beaconBMat.color.set(flip ? "#102844" : "#38a3ff");
    }
  } else {
    // With the case expired there is nothing left to judge: he bows and lets the gavel hang
    const expired = enemy.stunTimer > 0;
    rig.body.position.y = expired ? 0 : 0.22 + Math.sin(elapsed * 3.4) * 0.14;
    rig.body.rotation.x += ((expired ? 0.38 : 0) - rig.body.rotation.x) * 0.15;
    if (rig.spinner) {
      // The gavel goes up with the order and comes down with the verdict
      const rule = enemy.court?.rule;
      rig.spinner.rotation.x = expired ? 1.5 : rule ? (rule.left < 0.12 ? 0.95 : -1.15 - 0.25 * (1 - rule.left / rule.total)) : Math.sin(elapsed * 3.2) * 0.18;
    }
  }

  const wantFlash = bossFlash(enemy, elapsed);
  if (wantFlash !== rig.flashing) {
    rig.flashing = wantFlash;
    const mat = wantFlash ? SHARED_MAT.hitFlash : rig.baseBodyMat;
    for (let i = 0; i < rig.bodyMeshes.length; i++) {
      rig.bodyMeshes[i]!.material = mat;
    }
  }
}

export function disposeBossRig(rig: BossRig): void {
  rig.beaconAMat?.dispose();
  rig.beaconBMat?.dispose();
  (rig.lens?.material as THREE.Material | undefined)?.dispose();
}
