import * as THREE from "three";
import { INK } from "./palette";

// What flies off: sparks, sheets of paper, splinters, dust. Hundreds of them cost four draw calls. Everything stays small and
// short, because a crowd goes down several times a second.

export type DebrisKind = "spark" | "sheet" | "shard" | "dust";

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** How it is turned, and how fast it goes on turning. */
  rx: number;
  ry: number;
  spin: number;
  size: number;
  age: number;
  life: number;
  seed: number;
}

interface Sort {
  most: number;
  gravity: number;
  /** How much the air holds it back. */
  drag: number;
  life: readonly [number, number];
  speed: readonly [number, number];
  lift: readonly [number, number];
  size: readonly [number, number];
}

const SORTS: Record<DebrisKind, Sort> = {
  spark: { most: 90, gravity: 18, drag: 0, life: [0.35, 0.6], speed: [2.5, 9], lift: [3.5, 8], size: [0.14, 0.28] },
  sheet: { most: 48, gravity: 7, drag: 2.6, life: [0.9, 1.5], speed: [1.5, 5], lift: [4, 7.5], size: [0.8, 1.15] },
  shard: { most: 48, gravity: 20, drag: 0, life: [0.35, 0.7], speed: [2.5, 8], lift: [3, 7], size: [0.12, 0.3] },
  dust: { most: 60, gravity: -0.8, drag: 5, life: [0.35, 0.6], speed: [2, 5], lift: [0.6, 1.8], size: [0.16, 0.34] },
};

const GEO: Record<DebrisKind, () => THREE.BufferGeometry> = {
  spark: () => new THREE.OctahedronGeometry(1),
  sheet: () => new THREE.PlaneGeometry(0.34, 0.46),
  shard: () => new THREE.TetrahedronGeometry(1).scale(0.35, 1, 0.7),
  dust: () => new THREE.IcosahedronGeometry(1, 1),
};

const between = ([a, b]: readonly [number, number]): number => a + (b - a) * Math.random();

export class Debris {
  private readonly bits: Record<DebrisKind, Bit[]> = { spark: [], sheet: [], shard: [], dust: [] };
  private readonly meshes: Record<DebrisKind, THREE.InstancedMesh>;
  private readonly at = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor(parent: THREE.Object3D) {
    const mesh = (kind: DebrisKind): THREE.InstancedMesh => {
      const mat = new THREE.MeshBasicMaterial({ color: "#ffffff", side: kind === "sheet" ? THREE.DoubleSide : THREE.FrontSide });
      const m = new THREE.InstancedMesh(GEO[kind](), mat, SORTS[kind].most);
      // Made now, or the material would be compiled again when the first one gets a colour
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SORTS[kind].most * 3).fill(1), 3);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      parent.add(m);
      return m;
    };
    this.meshes = { spark: mesh("spark"), sheet: mesh("sheet"), shard: mesh("shard"), dust: mesh("dust") };
  }

  /** How many there are, for the tests. */
  count(kind: DebrisKind): number {
    return this.bits[kind].length;
  }

  burst(kind: DebrisKind, x: number, z: number, count: number, color: string = INK.paper, scale = 1, y = 0.9): void {
    const sort = SORTS[kind];
    const bits = this.bits[kind];
    this.color.set(color);
    const push = Math.min(1.5, scale);
    for (let i = Math.min(count, 14); i > 0 && bits.length < sort.most; i--) {
      const a = Math.random() * Math.PI * 2;
      const v = between(sort.speed) * push;
      this.color.toArray(this.meshes[kind].instanceColor!.array, bits.length * 3);
      bits.push({
        x,
        y,
        z,
        vx: Math.cos(a) * v,
        vy: between(sort.lift),
        vz: Math.sin(a) * v,
        rx: Math.random() * 6,
        ry: Math.random() * 6,
        spin: 4 + Math.random() * 5,
        size: between(sort.size) * scale,
        age: 0,
        life: between(sort.life),
        seed: Math.random() * 6,
      });
    }
    this.meshes[kind].instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    for (const kind of Object.keys(SORTS) as DebrisKind[]) {
      const bits = this.bits[kind];
      const mesh = this.meshes[kind];
      const { gravity, drag } = SORTS[kind];
      const colors = mesh.instanceColor!;
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i]!;
        b.age += dt;
        if (b.age >= b.life) {
          // The last one takes its place, and its colour comes along
          const last = bits.length - 1;
          bits[i] = bits[last]!;
          bits.pop();
          colors.copyAt(i, colors, last);
          colors.needsUpdate = true;
          continue;
        }
        const slow = Math.exp(-drag * dt);
        b.vx *= slow;
        b.vz *= slow;
        b.vy = b.vy * (b.vy > 0 || kind !== "sheet" ? slow : 1) - gravity * dt;
        // Paper does not drop, it sways down
        if (kind === "sheet") {
          b.vy = Math.max(-1.7, b.vy);
          b.vx += Math.sin(b.age * 7 + b.seed) * 7 * dt;
          b.vz += Math.cos(b.age * 6 + b.seed) * 7 * dt;
        }
        b.x += b.vx * dt;
        b.y = Math.max(0.06, b.y + b.vy * dt);
        b.z += b.vz * dt;
        const flying = b.y > 0.07 ? 1 : 0;
        b.rx += b.spin * dt * flying;
        b.ry += b.spin * 0.7 * dt * flying;
      }
      bits.forEach((b, i) => {
        const left = 1 - b.age / b.life;
        this.at.position.set(b.x, b.y, b.z);
        if (kind === "sheet" && b.y <= 0.07) this.at.rotation.set(-Math.PI / 2, 0, b.ry);
        else this.at.rotation.set(b.rx, b.ry, 0);
        // Dust spreads as it thins out; everything else shrinks at the end
        this.at.scale.setScalar(Math.max(0.001, b.size * (kind === "dust" ? (0.6 + 1.1 * (1 - left)) * Math.min(1, left * 2.2) : Math.min(1, left * 3))));
        this.at.updateMatrix();
        mesh.setMatrixAt(i, this.at.matrix);
      });
      mesh.count = bits.length;
      mesh.visible = bits.length > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  clear(): void {
    for (const kind of Object.keys(SORTS) as DebrisKind[]) this.bits[kind].length = 0;
    this.update(0);
  }
}
