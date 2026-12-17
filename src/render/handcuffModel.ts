import * as THREE from "three";
import type { EnemyState } from "../game/types";
import { SHARED_GEO, SHARED_MAT, toon } from "./materials";

export interface HandcuffRig {
  kind: "handcuff";
  root: THREE.Group;
  body: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  halo: THREE.Mesh;
  warningRing: THREE.Mesh;
  warningFill: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  fillMat: THREE.MeshBasicMaterial;
  cuffMeshes: THREE.Mesh[];
  flashing: boolean;
  phaseOffset: number;
}

const STEEL_MAT = toon("#c4ced9");
const CHAIN_MAT = toon("#687484");
const WING_MAT = toon("#fff7e0", { emissive: "#ffe4a0", emissiveIntensity: 0.35 });
const HALO_MAT = toon("#ffd859", { emissive: "#ffae19", emissiveIntensity: 0.8 });
const FUSE_STROBE_MAT = new THREE.MeshBasicMaterial({ color: "#ff4d3d" });

const BLAST_RADIUS = 3.6;

/** Rare airborne kamikaze: gleaming twin steel handcuffs with flapping white-gold angel wings & fuse warning ring. */
export function createHandcuffRig(): HandcuffRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.65;
  root.add(body);
  const cuffMeshes: THREE.Mesh[] = [];

  // Ground shadow blob
  const blob = new THREE.Mesh(SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.04;
  blob.scale.setScalar(0.55);
  root.add(blob);

  // Per-instance fuse danger ring on ground (hidden until fuseTimer > 0)
  const ringMat = new THREE.MeshBasicMaterial({
    color: "#ff5c4d",
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const warningRing = new THREE.Mesh(SHARED_GEO.ring, ringMat);
  warningRing.rotation.x = -Math.PI / 2;
  warningRing.position.y = 0.08;
  warningRing.scale.setScalar(BLAST_RADIUS);
  warningRing.visible = false;
  root.add(warningRing);

  const fillMat = new THREE.MeshBasicMaterial({
    color: "#ff5c4d",
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const warningFill = new THREE.Mesh(SHARED_GEO.shadowDisc, fillMat);
  warningFill.rotation.x = -Math.PI / 2;
  warningFill.position.y = 0.06;
  warningFill.scale.setScalar(0.5);
  warningFill.visible = false;
  root.add(warningFill);

  // Twin steel handcuff rings + short chain links
  for (const sx of [-0.42, 0.42]) {
    const cuff = new THREE.Mesh(SHARED_GEO.torus, STEEL_MAT);
    cuff.position.set(sx, 0, 0);
    cuff.scale.set(0.32, 0.32, 0.28);
    cuff.castShadow = true;
    body.add(cuff);
    cuffMeshes.push(cuff);

    const lock = new THREE.Mesh(SHARED_GEO.box, CHAIN_MAT);
    lock.position.set(sx * 0.52, 0.12, 0);
    lock.scale.set(0.14, 0.16, 0.14);
    body.add(lock);
  }
  const chain = new THREE.Mesh(SHARED_GEO.box, CHAIN_MAT);
  chain.position.set(0, 0.14, 0);
  chain.scale.set(0.34, 0.07, 0.07);
  body.add(chain);

  // Articulated feathered angel wings
  const buildWing = (side: -1 | 1): THREE.Group => {
    const wg = new THREE.Group();
    wg.position.set(side * 0.56, 0.1, -0.08);
    const feathers: [number, number, number, number][] = [
      [0.34, 0.12, 0.55, 0.16],
      [0.58, 0.24, 0.62, 0.14],
      [0.44, -0.06, 0.46, 0.13],
    ];
    for (const [fx, fy, fw, fh] of feathers) {
      const f = new THREE.Mesh(SHARED_GEO.box, WING_MAT);
      f.position.set(side * fx, fy, 0);
      f.rotation.z = side * 0.28;
      f.scale.set(fw, fh, 0.05);
      wg.add(f);
    }
    return wg;
  };
  const leftWing = buildWing(-1);
  const rightWing = buildWing(1);
  body.add(leftWing, rightWing);

  // Glowing golden angel halo hovering above the chain
  const halo = new THREE.Mesh(SHARED_GEO.torus, HALO_MAT);
  halo.rotation.x = Math.PI / 2;
  halo.position.set(0, 0.66, 0);
  halo.scale.set(0.28, 0.28, 0.2);
  body.add(halo);

  return {
    kind: "handcuff",
    root,
    body,
    leftWing,
    rightWing,
    halo,
    warningRing,
    warningFill,
    ringMat,
    fillMat,
    cuffMeshes,
    flashing: false,
    phaseOffset: Math.random() * Math.PI * 2,
  };
}

export function updateHandcuffRig(rig: HandcuffRig, enemy: EnemyState, elapsed: number): void {
  rig.root.position.set(enemy.x, 0, enemy.z);
  rig.root.rotation.y = enemy.yaw;
  rig.root.scale.setScalar(enemy.scale);

  const armed = enemy.fuseTimer > 0;
  const fuseDur = Math.max(0.05, enemy.fuseDuration || 0.52);
  const progress = armed ? Math.min(1, Math.max(0, (fuseDur - enemy.fuseTimer) / fuseDur)) : 0;

  // Hover & rapid angel-wing flap (faster when armed)
  const flapSpeed = armed ? 26 : 14;
  const flap = Math.sin(elapsed * flapSpeed + rig.phaseOffset) * 0.55;
  rig.leftWing.rotation.y = -0.25 + flap;
  rig.rightWing.rotation.y = 0.25 - flap;
  rig.body.position.y = 1.65 + Math.sin(elapsed * 6 + rig.phaseOffset) * 0.16;
  rig.body.scale.setScalar(armed ? 1 + progress * 0.35 + Math.sin(elapsed * 45) * 0.06 : 1);
  rig.halo.rotation.z = elapsed * (armed ? 8 : 2.5);

  // Ground blast radius telegraph ring + expanding inner danger fill
  rig.warningRing.visible = armed;
  rig.warningFill.visible = armed;
  if (armed) {
    const invScale = 1 / Math.max(0.1, enemy.scale);
    rig.warningRing.scale.setScalar(BLAST_RADIUS * invScale);
    rig.warningFill.scale.setScalar(Math.max(0.2, BLAST_RADIUS * progress) * invScale);
    const blink = Math.sin(elapsed * 42) > 0;
    rig.ringMat.color.set(blink ? "#ff3b30" : "#ffd859");
    rig.fillMat.opacity = 0.16 + progress * 0.28;
  }

  // Hit flash / fuse strobe
  const wantHit = enemy.hitFlashTimer > 0;
  const wantStrobe = armed && Math.sin(elapsed * 44) > 0;
  const targetMat = wantHit ? SHARED_MAT.hitFlash : wantStrobe ? FUSE_STROBE_MAT : STEEL_MAT;
  if (rig.cuffMeshes[0]!.material !== targetMat) {
    rig.flashing = wantHit;
    for (let i = 0; i < rig.cuffMeshes.length; i++) {
      rig.cuffMeshes[i]!.material = targetMat;
    }
  }
}

export function disposeHandcuffRig(rig: HandcuffRig): void {
  rig.ringMat.dispose();
  rig.fillMat.dispose();
}
