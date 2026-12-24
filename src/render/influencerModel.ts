import * as THREE from "three";
import type { EnemyState } from "../game/types";
import { bossFlash } from "./bossModels";
import { figure, makeTextSprite, SHARED_GEO, SHARED_MAT } from "./materials";
import { INK } from "./palette";

export interface InfluencerRig {
  kind: "influencer" | "clone";
  root: THREE.Group;
  body: THREE.Group;
  phoneArm: THREE.Group;
  legs: THREE.Mesh[];
  callout: THREE.Sprite;
  bodyMeshes: THREE.Mesh[];
  flashing: boolean;
}

const HOODIE = figure(INK.paper);
const SLEEVE = figure(INK.red);
const TROUSERS = figure("#1b2670");
const SKIN = figure("#efc2a6");
const CAP = figure("#1b2670");
const PHONE = figure("#101a52");
const RING_LIGHT = new THREE.MeshBasicMaterial({ color: "#fff3b0" });
const SCREEN = new THREE.MeshBasicMaterial({ color: "#ffffff" });
const REC = new THREE.MeshBasicMaterial({ color: INK.red });
/** Darker than under everyone else: this shadow is what tells him apart. */
const REAL_SHADOW = new THREE.MeshBasicMaterial({ color: INK.navy, transparent: true, opacity: 0.62, depthWrite: false });

/** One each, so nobody can be told apart by what they shout. */
const LINES = ["FOLLOW!", "LINK ÎN BIO!", "E PARTENERIAT!", "DAȚI SHARE!"];

/**
 * Influencerul and his fake accounts: the same figure to the last button, except that only the real one casts a shadow.
 * Keep it that way: anything else that differs gives him away.
 */
export function createInfluencerRig(kind: "influencer" | "clone", id: number): InfluencerRig {
  const real = kind === "influencer";
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const bodyMeshes: THREE.Mesh[] = [];
  const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = real;
    parent.add(m);
    return m;
  };

  if (real) {
    const shadow = new THREE.Mesh(SHARED_GEO.shadowDisc, REAL_SHADOW);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.05;
    shadow.scale.setScalar(0.95);
    root.add(shadow);
  }

  const legs = [-0.17, 0.17].map((x) => part(body, SHARED_GEO.cylinder8, TROUSERS, x, 0.36, 0, 0.13, 0.66, 0.13));
  for (const x of [-0.17, 0.17]) part(body, SHARED_GEO.box, SHARED_MAT.white, x, 0.06, 0.06, 0.2, 0.12, 0.34);

  bodyMeshes.push(part(body, SHARED_GEO.box, HOODIE, 0, 1.0, 0, 0.66, 0.74, 0.42));
  part(body, SHARED_GEO.box, SLEEVE, 0, 0.72, 0.01, 0.68, 0.14, 0.44);
  part(body, SHARED_GEO.sphereLow, SLEEVE, 0, 1.42, -0.12, 0.3, 0.17, 0.24); // the hood, down

  part(body, SHARED_GEO.sphereLow, SKIN, 0, 1.68, 0.02, 0.29, 0.3, 0.28);
  for (const x of [-0.1, 0.1]) part(body, SHARED_GEO.sphereLow, SHARED_MAT.dark, x, 1.7, 0.27, 0.04, 0.05, 0.04);
  part(body, SHARED_GEO.box, SHARED_MAT.white, 0, 1.56, 0.27, 0.16, 0.05, 0.04);
  part(body, SHARED_GEO.sphereLow, CAP, 0, 1.82, -0.02, 0.31, 0.2, 0.3);
  part(body, SHARED_GEO.box, CAP, 0, 1.78, -0.34, 0.3, 0.05, 0.24); // worn backwards

  // The ring light he never puts down stands behind his head, like a halo
  const light = part(body, SHARED_GEO.torus, RING_LIGHT, 0, 1.86, -0.42, 0.56, 0.56, 0.34);
  light.rotation.x = -0.25;
  part(body, SHARED_GEO.cylinder8, PHONE, 0, 1.0, -0.4, 0.035, 0.7, 0.035);

  const free = new THREE.Group();
  free.position.set(-0.42, 1.24, 0);
  free.rotation.set(-0.5, 0, -0.5);
  bodyMeshes.push(part(free, SHARED_GEO.cylinder8, SLEEVE, 0, -0.24, 0, 0.11, 0.5, 0.11));
  part(free, SHARED_GEO.sphereLow, SKIN, 0, -0.52, 0, 0.1, 0.1, 0.1);
  body.add(free);

  // Selfie stick
  const phoneArm = new THREE.Group();
  phoneArm.position.set(0.42, 1.24, 0.04);
  bodyMeshes.push(part(phoneArm, SHARED_GEO.cylinder8, SLEEVE, 0, -0.24, 0, 0.11, 0.5, 0.11));
  part(phoneArm, SHARED_GEO.sphereLow, SKIN, 0, -0.52, 0, 0.1, 0.1, 0.1);
  part(phoneArm, SHARED_GEO.cylinder8, PHONE, 0, -0.92, 0, 0.03, 0.8, 0.03);
  part(phoneArm, SHARED_GEO.box, PHONE, 0, -1.36, 0, 0.26, 0.44, 0.07);
  part(phoneArm, SHARED_GEO.box, SCREEN, 0, -1.36, -0.045, 0.2, 0.36, 0.02);
  part(phoneArm, SHARED_GEO.sphereLow, REC, 0.06, -1.22, 0.05, 0.05, 0.05, 0.03);
  body.add(phoneArm);

  const callout = makeTextSprite(LINES[id % LINES.length]!, "#ffffff", INK.navy);
  callout.scale.set(2.6, 0.65, 1);
  callout.position.set(0, 2.75, 0);
  callout.visible = false;
  root.add(callout);

  return { kind, root, body, phoneArm, legs, callout, bodyMeshes, flashing: false };
}

export function updateInfluencerRig(rig: InfluencerRig, enemy: EnemyState, elapsed: number): void {
  rig.root.position.set(enemy.x, 0, enemy.z);
  rig.root.rotation.y = enemy.yaw;
  rig.root.scale.setScalar(enemy.scale);

  // The same dance for all four, always on the beat
  const beat = Math.sin(elapsed * 7);
  const charging = enemy.bossChargeTimer > 0;
  const bracing = enemy.bossChargeTelegraph > 0;
  rig.body.position.y = Math.abs(beat) * 0.09;
  rig.body.rotation.set(charging ? 0.45 : bracing ? -0.2 : 0, 0, charging || bracing ? 0 : beat * 0.07);
  rig.phoneArm.rotation.set(-2.05 + Math.sin(elapsed * 3.5) * 0.12, 0, -0.35);
  rig.legs.forEach((leg, i) => (leg.rotation.x = Math.sin(elapsed * (charging ? 18 : 7) + i * Math.PI) * 0.45));

  rig.callout.visible = enemy.calloutTimer > 0;
  const flash = bossFlash(enemy, elapsed);
  if (flash !== rig.flashing) {
    rig.flashing = flash;
    rig.bodyMeshes.forEach((m, i) => (m.material = flash ? SHARED_MAT.hitFlash : i === 0 ? HOODIE : SLEEVE));
  }
}

export function disposeInfluencerRig(rig: InfluencerRig): void {
  rig.callout.material.map?.dispose();
  rig.callout.material.dispose();
}
