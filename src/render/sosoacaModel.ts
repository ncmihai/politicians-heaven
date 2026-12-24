import * as THREE from "three";
import type { Skeleton } from "./characterModels";
import { figure, SHARED_MAT } from "./materials";
import { limb, mesh, sphere } from "./rig";

const FLAG = { blue: "#002b7f", yellow: "#fcd116", red: "#ce1126" };
const MEGAPHONE_RED_MAT = figure("#e03b3b", { side: THREE.DoubleSide });
const MEGAPHONE_WHITE_MAT = figure("#ffffff", { side: THREE.DoubleSide });

export function muzzleMesh(): THREE.Group {
  const g = new THREE.Group();
  const leather = figure("#2b221c");
  const shell = mesh(new THREE.SphereGeometry(0.24, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), leather);
  shell.rotation.x = Math.PI / 2;
  shell.scale.set(1.15, 1, 0.8);
  g.add(shell);
  const bar = figure("#d9cdb4");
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
    g.add(mesh(new THREE.SphereGeometry(r, 24, 14, start, (Math.PI * 2) / 3), figure(color)));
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
    g.add(mesh(new THREE.CylinderGeometry(rTop, rBottom, h, 18, 1, false, start, (Math.PI * 2) / 3), figure(color)));
  }
  g.position.y = y;
  return g;
}

/** After createSosoaca from Dragon Arena (src/dragons/humanModel.js). */
export function buildSosoaca(sk: Skeleton): void {
  const { body, head } = sk;
  const skin = figure("#f2c9b0");
  const hair = figure("#e6c87a");
  const white = SHARED_MAT.white;
  const dark = SHARED_MAT.dark;

  // Voluminous tricolor coat, yellow scarf, blue lanyard + white badge
  body.add(tricolorSphere(0.66, 0, 1.08, 0, 1.12, 1.08, 0.95));
  body.add(tricolorCylinder(0.62, 0.72, 0.5, 0.55));
  const scarf = mesh(new THREE.TorusGeometry(0.3, 0.12, 8, 18), figure(FLAG.yellow), 0, 1.62, 0.05);
  scarf.rotation.x = Math.PI / 2;
  body.add(scarf);
  for (const side of [-1, 1]) {
    body.add(limb(new THREE.Vector3(side * 0.2, 1.62, 0.32), new THREE.Vector3(0.02 * side, 1.0, 0.7), 0.02, figure("#5a8ad6")));
  }
  body.add(mesh(new THREE.BoxGeometry(0.16, 0.2, 0.03), white, 0, 0.92, 0.72));

  // Head: shoulder-length blonde hair, thin glasses, black muzzle
  head.position.set(0, 2.0, 0.08);
  head.add(sphere(0.53, skin, 0, 0, 0, 1, 1.05, 0.95));
  head.add(sphere(0.555, hair, 0, 0.12, -0.05, 1.02, 0.92, 1));
  for (const side of [-1, 1]) {
    head.add(sphere(0.2, hair, side * 0.45, -0.3, 0.05, 0.7, 1.9, 0.9));
    head.add(sphere(0.13, white, side * 0.19, 0.06, 0.44, 1, 0.8, 0.6));
    head.add(sphere(0.07, figure("#6a8aa8"), side * 0.19, 0.05, 0.5, 1, 0.9, 0.6));
    head.add(sphere(0.035, dark, side * 0.19, 0.05, 0.53));
    head.add(mesh(new THREE.TorusGeometry(0.13, 0.012, 6, 16), figure("#c9c4bb"), side * 0.19, 0.06, 0.52));
    head.add(mesh(new THREE.BoxGeometry(0.17, 0.03, 0.04), figure("#c9a860"), side * 0.19, 0.22, 0.49));
  }
  body.add(sphere(0.5, hair, 0, 1.8, -0.22, 1.1, 1.0, 0.6));
  const muzzle = muzzleMesh();
  muzzle.position.set(0, -0.16, 0.42);
  head.add(muzzle);

  // Red left sleeve with the megaphone, blue right sleeve with the next muzzle to throw
  sk.arm("left", [0.62, 1.38, 0.02], [0.5, 0.95, 0.38]).cover(0, 1, 0.15, figure(FLAG.red)).hand.add(sphere(0.12, skin, 0, 0, 0));
  sk.arm("right", [-0.62, 1.38, 0.02], [-0.58, 1.05, 0.45]).cover(0, 1, 0.15, figure(FLAG.blue)).hand.add(sphere(0.12, skin, 0, 0, 0));

  const next = muzzleMesh();
  next.scale.setScalar(1.2);
  next.rotation.y = 0.35;
  sk.holds("right", next, [0, 0.01, 0.17]);

  const megaphone = new THREE.Group();
  const cone = mesh(new THREE.CylinderGeometry(0.09, 0.32, 0.55, 16, 1, true), MEGAPHONE_RED_MAT);
  cone.rotation.x = -Math.PI / 2;
  const band = mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.06, 16, 1, true), MEGAPHONE_WHITE_MAT, 0, 0, 0.26);
  band.rotation.x = Math.PI / 2;
  megaphone.add(cone, band, mesh(new THREE.BoxGeometry(0.06, 0.22, 0.08), figure("#2b2b30"), 0, -0.16, -0.05));
  sk.holds("left", megaphone, [0, 0, 0.12]);

  sk.stand("#2c2a33", "#3a2a22", 0.26, 1.06);
}
