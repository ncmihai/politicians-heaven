import * as THREE from "three";
import { DASH_DURATION } from "../game/simulation";
import type { PlayerState } from "../game/types";
import { SHARED_GEO, SHARED_MAT, makeTextSprite, toon } from "./materials";

const FLAG = { blue: "#002b7f", yellow: "#fcd116", red: "#ce1126" };
const MEGAPHONE_RED_MAT = toon("#e03b3b", { side: THREE.DoubleSide });
const MEGAPHONE_WHITE_MAT = toon("#ffffff", { side: THREE.DoubleSide });

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function sphere(
  r: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Mesh {
  const m = mesh(new THREE.SphereGeometry(r, 16, 12), mat, x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

function limb(from: THREE.Vector3, to: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(to, from);
  const m = mesh(new THREE.CylinderGeometry(r, r, dir.length(), 10), mat);
  m.position.copy(from).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

function nerfGun(): THREE.Group {
  const gun = new THREE.Group();
  gun.position.set(-0.58, 1.1, 0.6);
  gun.add(mesh(new THREE.BoxGeometry(0.24, 0.3, 0.7), toon("#ff8a1f")));
  const barrel = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.45, 10), toon("#2f7de1"), 0, 0.05, 0.5);
  barrel.rotation.x = Math.PI / 2;
  gun.add(barrel);
  gun.add(mesh(new THREE.BoxGeometry(0.14, 0.3, 0.16), toon("#ffd23f"), 0, -0.25, -0.15));
  return gun;
}

function muzzleMesh(): THREE.Group {
  const g = new THREE.Group();
  const leather = toon("#2b221c");
  const shell = mesh(new THREE.SphereGeometry(0.24, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), leather);
  shell.rotation.x = Math.PI / 2;
  shell.scale.set(1.15, 1, 0.8);
  g.add(shell);
  const bar = toon("#d9cdb4");
  for (let i = -2; i <= 2; i++) g.add(mesh(new THREE.BoxGeometry(0.025, 0.16, 0.02), bar, i * 0.055, -0.02, 0.2));
  for (const side of [-1, 1]) {
    const strap = mesh(new THREE.BoxGeometry(0.04, 0.04, 0.42), leather, side * 0.3, 0.02, -0.12);
    strap.rotation.y = side * 0.55;
    g.add(strap);
  }
  return g;
}

function tricolorSphere(r: number, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Group {
  const g = new THREE.Group();
  const slices: [string, number][] = [
    [FLAG.yellow, Math.PI / 6],
    [FLAG.red, (Math.PI * 5) / 6],
    [FLAG.blue, (Math.PI * 3) / 2],
  ];
  for (const [color, start] of slices) {
    g.add(mesh(new THREE.SphereGeometry(r, 24, 14, start, (Math.PI * 2) / 3), toon(color)));
  }
  g.position.set(x, y, z);
  g.scale.set(sx, sy, sz);
  return g;
}

function tricolorCylinder(rTop: number, rBottom: number, h: number, y: number): THREE.Group {
  const g = new THREE.Group();
  const slices: [string, number][] = [
    [FLAG.yellow, -Math.PI / 3],
    [FLAG.red, Math.PI / 3],
    [FLAG.blue, Math.PI],
  ];
  for (const [color, start] of slices) {
    g.add(mesh(new THREE.CylinderGeometry(rTop, rBottom, h, 18, 1, false, start, (Math.PI * 2) / 3), toon(color)));
  }
  g.position.y = y;
  return g;
}

export interface SosoacaRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  legs: THREE.Group[];
  gun: THREE.Group;
  megaphone: THREE.Group;
  megaphoneBase: THREE.Vector3;
  shoutMark: THREE.Sprite;
  accentRing: THREE.Mesh;
  walkPhase: number;
}

/** Faithful port of createSosoaca from dragon-arena/src/dragons/humanModel.js + accent ring for Co-op. */
export function createSosoacaModel(accentColor: string): SosoacaRig {
  const skin = toon("#f2c9b0");
  const hair = toon("#e6c87a");
  const white = SHARED_MAT.white;
  const dark = SHARED_MAT.dark;

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Voluminous tricolor coat, yellow scarf, blue lanyard + white badge
  body.add(tricolorSphere(0.66, 0, 1.08, 0, 1.12, 1.08, 0.95));
  body.add(tricolorCylinder(0.62, 0.72, 0.5, 0.55));
  const scarf = mesh(new THREE.TorusGeometry(0.3, 0.12, 8, 18), toon(FLAG.yellow), 0, 1.62, 0.05);
  scarf.rotation.x = Math.PI / 2;
  body.add(scarf);
  for (const side of [-1, 1]) {
    body.add(limb(new THREE.Vector3(side * 0.2, 1.62, 0.32), new THREE.Vector3(0.02 * side, 1.0, 0.7), 0.02, toon("#5a8ad6")));
  }
  body.add(mesh(new THREE.BoxGeometry(0.16, 0.2, 0.03), white, 0, 0.92, 0.72));

  // Head: shoulder-length blonde hair, thin glasses, black muzzle
  const head = new THREE.Group();
  head.position.set(0, 2.0, 0.08);
  body.add(head);
  head.add(sphere(0.53, skin, 0, 0, 0, 1, 1.05, 0.95));
  head.add(sphere(0.555, hair, 0, 0.12, -0.05, 1.02, 0.92, 1));
  for (const side of [-1, 1]) {
    head.add(sphere(0.2, hair, side * 0.45, -0.3, 0.05, 0.7, 1.9, 0.9));
    head.add(sphere(0.13, white, side * 0.19, 0.06, 0.44, 1, 0.8, 0.6));
    head.add(sphere(0.07, toon("#6a8aa8"), side * 0.19, 0.05, 0.5, 1, 0.9, 0.6));
    head.add(sphere(0.035, dark, side * 0.19, 0.05, 0.53));
    head.add(mesh(new THREE.TorusGeometry(0.13, 0.012, 6, 16), toon("#c9c4bb"), side * 0.19, 0.06, 0.52));
    head.add(mesh(new THREE.BoxGeometry(0.17, 0.03, 0.04), toon("#c9a860"), side * 0.19, 0.22, 0.49));
  }
  body.add(sphere(0.5, hair, 0, 1.8, -0.22, 1.1, 1.0, 0.6));
  const muzzle = muzzleMesh();
  muzzle.position.set(0, -0.16, 0.42);
  head.add(muzzle);

  // Arms: red left sleeve, blue right sleeve, Nerf blaster, red-white megaphone
  const shL = new THREE.Vector3(0.62, 1.38, 0.02);
  const handL = new THREE.Vector3(0.5, 0.95, 0.38);
  body.add(limb(shL, handL, 0.15, toon(FLAG.red)));
  body.add(sphere(0.12, skin, handL.x, handL.y, handL.z));
  const shR = new THREE.Vector3(-0.62, 1.38, 0.02);
  const handR = new THREE.Vector3(-0.58, 1.05, 0.45);
  body.add(limb(shR, handR, 0.15, toon(FLAG.blue)));
  body.add(sphere(0.12, skin, handR.x, handR.y, handR.z));

  const gun = nerfGun();
  body.add(gun);

  const megaphone = new THREE.Group();
  const cone = mesh(new THREE.CylinderGeometry(0.09, 0.32, 0.55, 16, 1, true), MEGAPHONE_RED_MAT);
  cone.rotation.x = -Math.PI / 2;
  megaphone.add(cone);
  const band = mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.06, 16, 1, true), MEGAPHONE_WHITE_MAT, 0, 0, 0.26);
  band.rotation.x = Math.PI / 2;
  megaphone.add(band);
  megaphone.add(mesh(new THREE.BoxGeometry(0.06, 0.22, 0.08), toon("#2b2b30"), 0, -0.16, -0.05));
  const megaphoneBase = new THREE.Vector3(0.5, 0.95, 0.5);
  megaphone.position.copy(megaphoneBase);
  body.add(megaphone);

  const legs: THREE.Group[] = [];
  for (const side of [1, -1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.26, 0.72, 0);
    leg.add(mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.62, 10), toon("#2c2a33"), 0, -0.3, 0));
    leg.add(mesh(new THREE.BoxGeometry(0.27, 0.14, 0.42), toon("#3a2a22"), 0, -0.64, 0.07));
    root.add(leg);
    legs.push(leg);
  }

  // "AAAAAAAA!" sprite shown above head while shouting
  const shoutMark = makeTextSprite("AAAAAAAA!", "#ffd23f", "#8a1c1c");
  shoutMark.scale.set(4.4, 1.1, 1);
  shoutMark.position.set(0, 3.6, 0);
  shoutMark.visible = false;
  root.add(shoutMark);

  // Subtle player accent ring under feet (also differentiates Co-op players P1–P4)
  const accentRing = new THREE.Mesh(
    SHARED_GEO.ring,
    new THREE.MeshBasicMaterial({ color: accentColor, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
  );
  accentRing.rotation.x = -Math.PI / 2;
  accentRing.position.y = 0.05;
  accentRing.scale.setScalar(1.05);
  root.add(accentRing);

  return {
    root,
    body,
    head,
    legs,
    gun,
    megaphone,
    megaphoneBase,
    shoutMark,
    accentRing,
    walkPhase: 0,
  };
}

/** Disposes per-rig GPU buffers, CanvasTexture, and non-shared materials cleanly. */
export function disposeSosoacaRig(rig: SosoacaRig): void {
  const sharedGeos = new Set<THREE.BufferGeometry>(Object.values(SHARED_GEO));
  rig.root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && m.geometry && !sharedGeos.has(m.geometry)) {
      m.geometry.dispose();
    }
  });
  (rig.accentRing.material as THREE.Material).dispose();
  const spriteMat = rig.shoutMark.material;
  spriteMat.map?.dispose();
  spriteMat.dispose();
}

export function updateSosoacaRig(rig: SosoacaRig, player: PlayerState, dt: number, elapsed: number): void {
  rig.root.position.set(player.x, 0, player.z);
  rig.root.rotation.y = player.yaw;

  // Downed posture in Co-op
  if (player.status === "downed") {
    rig.body.rotation.x = -Math.PI * 0.44;
    rig.body.position.y = -0.35;
    rig.shoutMark.visible = false;
    return;
  }
  rig.body.rotation.x = 0;

  // Walk cycle + Dash lean
  const speed = Math.hypot(player.vx, player.vz);
  if (speed > 0.3) {
    rig.walkPhase += dt * Math.min(18, speed * 1.4);
    const swing = Math.sin(rig.walkPhase) * 0.55;
    rig.legs[0]!.rotation.x = swing;
    rig.legs[1]!.rotation.x = -swing;
    rig.body.position.y = Math.abs(Math.sin(rig.walkPhase)) * 0.1;
    rig.body.rotation.z = Math.sin(rig.walkPhase) * 0.06;
  } else {
    rig.legs[0]!.rotation.x *= 0.8;
    rig.legs[1]!.rotation.x *= 0.8;
    rig.body.position.y = Math.sin(elapsed * 2.5) * 0.03;
    rig.body.rotation.z *= 0.8;
  }

  // Soulsborne 360° dodge roll during active dash + glowing i-frame ring feedback
  const ringMat = rig.accentRing.material as THREE.MeshBasicMaterial;
  if (player.dashTimer > 0) {
    const progress = 1 - player.dashTimer / DASH_DURATION;
    rig.body.rotation.x = progress * Math.PI * 2;
    rig.body.position.y = 0.25 + Math.sin(progress * Math.PI) * 0.45;
    ringMat.color.set("#72fff2");
    ringMat.opacity = 0.95;
    rig.accentRing.scale.setScalar(1.38);
  } else {
    rig.body.rotation.x = 0;
    ringMat.color.set(player.invulnTimer > 0 ? "#a8ffef" : player.accentColor);
    ringMat.opacity = player.invulnTimer > 0 ? 0.9 : 0.7;
    rig.accentRing.scale.setScalar(player.invulnTimer > 0 ? 1.2 : 1.05);
  }

  // Hit shake
  if (player.hitFlashTimer > 0) {
    const k = player.hitFlashTimer / 0.22;
    rig.body.position.x = Math.sin(elapsed * 70) * 0.18 * k;
  } else {
    rig.body.position.x = 0;
  }

  // Invulnerability blink
  rig.body.visible = player.invulnTimer <= 0 || player.dashTimer > 0 || Math.floor(elapsed * 22) % 2 === 0;

  // Megaphone animation ported from dragon-arena/src/dragons/dragon.js
  const shouting = player.megaphoneAnimTimer > 0;
  const k2 = Math.min(1, dt * 14);
  const tx = shouting ? 0 : rig.megaphoneBase.x;
  const ty = shouting ? 1.8 : rig.megaphoneBase.y;
  const tz = shouting ? 0.95 : rig.megaphoneBase.z;
  rig.megaphone.position.x += (tx - rig.megaphone.position.x) * k2;
  rig.megaphone.position.y += (ty - rig.megaphone.position.y) * k2;
  rig.megaphone.position.z += (tz - rig.megaphone.position.z) * k2;
  rig.megaphone.scale.setScalar(shouting ? 1.32 + Math.sin(elapsed * 30) * 0.08 : 1);
  rig.shoutMark.visible = shouting;
  if (shouting) {
    rig.shoutMark.scale.set(4.5 + Math.sin(elapsed * 25) * 0.35, 1.1 + Math.sin(elapsed * 25) * 0.1, 1);
  }

  // Gun fire recoil
  rig.gun.position.z = 0.6 - Math.min(0.18, player.fireCooldown * 0.5);
}
