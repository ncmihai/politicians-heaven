import * as THREE from "three";
import type { EnemyKind } from "../game/types";
import { SHARED_MAT } from "./materials";
import { INK } from "./palette";
import { clamp } from "./rig";

// The big ones do not get thrown over like the crowd. They stagger, tip away from the last blow, land hard, lie there long
// enough to enjoy it, then crumble.

interface Weight {
  /** Seconds of staggering, of falling, and on the ground. */
  stagger: number;
  fall: number;
  rest: number;
  /** From the middle to the edge it tips over, at scale 1. */
  edge: number;
  /** Cars go over on their side, whatever pushed them. */
  sideways?: boolean;
}

const BIG: Weight = { stagger: 0.28, fall: 0.6, rest: 0.75, edge: 0.35 };
const WEIGHTS: Partial<Record<EnemyKind, Weight>> = {
  mediaBoss: { ...BIG, edge: 0.56, sideways: true },
  smecher: { ...BIG, fall: 0.5, edge: 0.6, sideways: true },
  iliescu: { ...BIG, stagger: 0.45, fall: 0.75, rest: 0.9 },
  bear: { stagger: 0.05, fall: 0.3, rest: 0.4, edge: 0.4, sideways: true },
  // A fake account is a cardboard figure
  clone: { stagger: 0, fall: 0.28, rest: 0.2, edge: 0.1 },
  clock: { stagger: 0.05, fall: 0.35, rest: 0.3, edge: 0.3 },
};
const CRUMBLE_SEC = 0.22;
/** For a moment after the last blow, on a page printed in two inks (see impact.ts), a boss is the red one. */
const RED_SEC = 0.07;
const RED_MAT = new THREE.MeshBasicMaterial({ color: INK.red });

/** Longest time a boss takes to be gone: the page that ends the stage waits for it. */
export const TOPPLE_SEC = 0.45 + 0.75 + 0.9 + CRUMBLE_SEC;

/** Called on a new figure, so that the last hit does not leave it white all the way down. */
export function rememberColours(root: THREE.Object3D): void {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.userData.own = (o as THREE.Mesh).material;
  });
}

export interface Ending {
  /** It hits the ground at (x, z). */
  onLand: (x: number, z: number, scale: number, big: boolean) => void;
  onGone: (x: number, z: number, scale: number) => void;
}

export class Topple {
  private readonly weight: Weight;
  private readonly big: boolean;
  private readonly from = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly tip = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly scale: number;
  private dx: number;
  private dz: number;
  private t = 0;
  private landed = false;
  private readonly red: [THREE.Mesh, THREE.Mesh["material"]][] = [];

  constructor(
    readonly root: THREE.Group,
    kind: EnemyKind,
    dx: number,
    dz: number,
    private readonly ending: Ending,
    red = false,
  ) {
    this.weight = WEIGHTS[kind] ?? BIG;
    this.big = kind !== "bear" && kind !== "clone" && kind !== "clock";
    this.scale = root.scale.x;
    this.from.copy(root.position);
    this.turn.copy(root.quaternion);
    const far = Math.hypot(dx, dz);
    const yaw = root.rotation.y;
    // No direction: over on its back
    this.dx = far > 0.01 ? dx / far : -Math.sin(yaw);
    this.dz = far > 0.01 ? dz / far : -Math.cos(yaw);
    if (this.weight.sideways) {
      const side = this.dx * Math.cos(yaw) - this.dz * Math.sin(yaw) >= 0 ? 1 : -1;
      this.dx = Math.cos(yaw) * side;
      this.dz = -Math.sin(yaw) * side;
    }
    this.axis.set(this.dz, 0, -this.dx);
    // Marks on the ground and speech do not tip over with it
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material === SHARED_MAT.hitFlash && o.userData.own) m.material = o.userData.own as THREE.Material;
      const mat = m.isMesh ? (m.material as THREE.Material) : null;
      if ((o as THREE.Sprite).isSprite || (mat instanceof THREE.MeshBasicMaterial && mat.transparent)) o.visible = false;
      else if (red && m.isMesh) {
        this.red.push([m, m.material]);
        m.material = RED_MAT;
      }
    });
  }

  /** False once it is gone. */
  step(dt: number): boolean {
    const { stagger, fall, rest, edge } = this.weight;
    this.t += dt;
    if (this.t > RED_SEC) for (const [mesh, own] of this.red.splice(0)) mesh.material = own;
    const k = clamp((this.t - stagger) / fall, 0, 1);
    const lying = this.t - stagger - fall;
    // Slow at first, like anything tall; on the ground it bounces once
    let angle = 1.52 * k ** 2.4;
    if (lying > 0) angle -= 0.2 * Math.max(0, Math.sin((lying / 0.24) * Math.PI)) * (lying < 0.24 ? 1 : 0);
    if (this.t < stagger) angle = 0.07 * Math.sin(this.t * 34) * (this.t / Math.max(0.01, stagger));
    const reach = edge * this.scale;
    this.root.position.set(
      this.from.x + this.dx * reach * (1 - Math.cos(angle)),
      (this.from.y > 0 ? this.from.y * (1 - k) ** 2 : this.from.y) + reach * Math.sin(Math.max(0, angle)),
      this.from.z + this.dz * reach * (1 - Math.cos(angle)),
    );
    this.root.quaternion.copy(this.turn).premultiply(this.tip.setFromAxisAngle(this.axis, angle));
    if (lying >= 0 && !this.landed) {
      this.landed = true;
      this.ending.onLand(this.from.x + this.dx * this.scale, this.from.z + this.dz * this.scale, this.scale, this.big);
    }
    const left = clamp((rest + CRUMBLE_SEC - lying) / CRUMBLE_SEC, 0, 1);
    this.root.scale.setScalar(Math.max(0.001, this.scale * left));
    if (left > 0) return true;
    this.ending.onGone(this.from.x + this.dx * this.scale, this.from.z + this.dz * this.scale, this.scale);
    return false;
  }
}
