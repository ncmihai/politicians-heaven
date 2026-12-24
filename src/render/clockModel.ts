import * as THREE from "three";
import type { EnemyState } from "../game/types";
import { figure, SHARED_GEO, SHARED_MAT } from "./materials";
import { INK } from "./palette";

export interface ClockRig {
  kind: "clock";
  root: THREE.Group;
  head: THREE.Group;
  hands: THREE.Mesh[];
  /** Shows how much is left of it. */
  ring: THREE.Mesh;
}

const POST = figure("#1b2670");
const FACE = figure("#ffffff");
const HAND = figure(INK.red);
// Yellow is what you can use: run to it and hit it
const RING = new THREE.MeshBasicMaterial({ color: INK.yellow, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });

/** A street clock running backwards. Smash it before Iliescu gets his time back. */
export function createClockRig(): ClockRig {
  const root = new THREE.Group();
  const head = new THREE.Group();
  const part = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  part(root, SHARED_GEO.cylinder8, POST, 0, 0.12, 0, 0.6, 0.24, 0.6);
  part(root, SHARED_GEO.cylinder8, POST, 0, 1.3, 0, 0.14, 2.4, 0.14);

  // Two faces, so it reads from anywhere
  head.position.y = 3.05;
  root.add(head);
  part(head, SHARED_GEO.cylinder, POST, 0, 0, 0, 1.02, 0.42, 1.02).rotation.x = Math.PI / 2;
  part(head, SHARED_GEO.cylinder, FACE, 0, 0, 0, 0.84, 0.5, 0.84).rotation.x = Math.PI / 2;
  const hands: THREE.Mesh[] = [];
  for (const side of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      part(head, SHARED_GEO.box, POST, Math.cos(a) * 0.66, Math.sin(a) * 0.66, side * 0.25, 0.14, 0.14, 0.05);
    }
    for (const [length, width] of [[0.56, 0.1], [0.38, 0.14]] as const) {
      const pivot = new THREE.Group();
      pivot.position.z = side * 0.28;
      head.add(pivot);
      const hand = part(pivot, SHARED_GEO.box, HAND, 0, length / 2, 0, width, length, 0.05);
      hand.userData.pivot = pivot;
      hands.push(hand);
    }
  }

  const ring = new THREE.Mesh(SHARED_GEO.ring, RING);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.21;
  root.add(ring);
  const blob = new THREE.Mesh(SHARED_GEO.shadowDisc, SHARED_MAT.shadowBlob);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.2;
  blob.scale.setScalar(0.9);
  root.add(blob);
  return { kind: "clock", root, head, hands, ring };
}

export function updateClockRig(rig: ClockRig, clock: EnemyState, elapsed: number): void {
  const left = Math.max(0, clock.hp / Math.max(1, clock.maxHp));
  const hit = clock.hitFlashTimer > 0;
  rig.root.position.set(clock.x, 0, clock.z);
  rig.root.rotation.y = clock.yaw;
  rig.head.rotation.z = Math.sin(elapsed * 19 + clock.id) * (0.05 + (1 - left) * 0.32);
  rig.head.scale.setScalar(hit ? 1.12 : 1);
  rig.hands.forEach((hand, i) => ((hand.userData.pivot as THREE.Group).rotation.z = elapsed * (i % 2 === 0 ? 6 : 1.4)));
  rig.ring.scale.setScalar(1.3 + left * 1.3 + Math.sin(elapsed * 6) * 0.06);
}
