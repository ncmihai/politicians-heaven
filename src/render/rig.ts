import * as THREE from "three";
import { BAKED, BAKED_THIN } from "./materials";

// What every figure is made of: joints, springs, arms that stretch, and baking, which melts the small parts of a joint
// into one shape. The idea comes from Dragon Arena (src/dragons/rig.js, animator.js): there are no recorded animations,
// every pose is worked out each frame from what the figure is doing.
//
// In the space of a figure +Z is forward, +X its left hand, +Y up.

export const clamp = THREE.MathUtils.clamp;
export const lerp = THREE.MathUtils.lerp;

/** Closes in on a value, at the same pace whatever the frame rate. */
export function toward(now: number, to: number, rate: number, dt: number): number {
  return now + (to - now) * (1 - Math.exp(-rate * dt));
}

export function turnToward(now: number, to: number, rate: number, dt: number): number {
  const off = Math.atan2(Math.sin(to - now), Math.cos(to - now));
  return now + off * (1 - Math.exp(-rate * dt));
}

/** Pulls towards its target, overshoots a little and settles: recoil, hits, landings. A push is added to `v`. */
export class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly stiff: number,
    private readonly damp: number,
  ) {}

  step(dt: number, to = 0): number {
    // Small steps, so it moves the same at 30 and at 144 frames per second
    for (let left = Math.min(dt, 0.1); left > 1e-6; ) {
      const h = Math.min(left, 1 / 120);
      this.v += ((to - this.x) * this.stiff - this.v * this.damp) * h;
      this.x += this.v * h;
      left -= h;
    }
    return this.x;
  }
}

/** A group that turns around (x, y, z). The parts keep the places they had in `parent`. */
export function joint(parent: THREE.Object3D, x: number, y: number, z: number, ...parts: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  for (const p of parts) {
    p.position.x -= x;
    p.position.y -= y;
    p.position.z -= z;
    g.add(p);
  }
  parent.add(g);
  return g;
}

/** One solid part, in its place. */
export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export function sphere(r: number, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const m = mesh(new THREE.SphereGeometry(r, 16, 12), mat, x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

/** A thin rod between two points. */
export function limb(from: THREE.Vector3, to: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(to, from);
  const m = mesh(new THREE.CylinderGeometry(r, r, dir.length(), 10), mat);
  m.position.copy(from).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}

/** An arm of rubber: the hand goes where it is told to and the sleeve stretches after it. */
export class Arm {
  readonly root = new THREE.Group();
  /** One unit long, from the shoulder up; turned and stretched to reach the hand. */
  readonly sleeve = new THREE.Group();
  readonly hand = new THREE.Group();
  /** Where the hand rests, from the shoulder. */
  readonly rest: THREE.Vector3;
  readonly shoulder: THREE.Vector3;

  constructor(shoulder: THREE.Vector3, hand: THREE.Vector3) {
    this.shoulder = shoulder.clone();
    this.rest = hand.clone().sub(shoulder);
    this.root.position.copy(shoulder);
    this.root.add(this.sleeve, this.hand);
    this.reach(this.rest);
  }

  /** Cloth or skin between two points of the arm: 0 is the shoulder, 1 the hand. */
  cover(from: number, to: number, r: number, mat: THREE.Material): this {
    this.sleeve.add(mesh(new THREE.CylinderGeometry(r, r, to - from, 10), mat, 0, (from + to) / 2, 0));
    return this;
  }

  /** `to` is measured from the shoulder. */
  reach(to: THREE.Vector3): void {
    this.hand.position.copy(to);
    const length = Math.max(0.05, to.length());
    this.sleeve.quaternion.setFromUnitVectors(UP, _dir.copy(to).divideScalar(length));
    this.sleeve.scale.set(1, length, 1);
  }
}

const _v = new THREE.Vector3();
const _toFrame = new THREE.Matrix4();
const _place = new THREE.Matrix4();
const _normals = new THREE.Matrix3();
const _shine = new THREE.Color();

/**
 * Melts meshes into one shape, in the space of `frame`. Colours move into the vertices: `color` takes light, `shine` does
 * not. `coat` marks the parts that change colour when the figure is hit.
 */
export function bake(meshes: readonly THREE.Mesh[], frame: THREE.Object3D, coat?: THREE.Material): THREE.BufferGeometry {
  const count = meshes.reduce((n, m) => n + m.geometry.getAttribute("position").count, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const shine = new Float32Array(count * 3);
  const coats = new Float32Array(count);
  const index: number[] = [];
  frame.updateWorldMatrix(true, true);
  _toFrame.copy(frame.matrixWorld).invert();
  let at = 0;
  for (const m of meshes) {
    _place.multiplyMatrices(_toFrame, m.matrixWorld);
    _normals.getNormalMatrix(_place);
    const p = m.geometry.getAttribute("position");
    const n = m.geometry.getAttribute("normal");
    const mat = m.material as THREE.MeshToonMaterial | THREE.MeshBasicMaterial;
    const flat = mat instanceof THREE.MeshBasicMaterial;
    if (flat) _shine.copy(mat.color);
    else _shine.copy(mat.emissive).multiplyScalar(mat.emissiveIntensity);
    for (let i = 0; i < p.count; i++) {
      const v = (at + i) * 3;
      _v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(_place).toArray(position, v);
      _v.set(n.getX(i), n.getY(i), n.getZ(i)).applyMatrix3(_normals).normalize().toArray(normal, v);
      if (!flat) mat.color.toArray(color, v);
      _shine.toArray(shine, v);
      coats[at + i] = mat === coat ? 1 : 0;
    }
    const faces = m.geometry.index;
    const corners = faces ? faces.count : p.count;
    for (let i = 0; i < corners; i++) index.push(at + (faces ? faces.getX(i) : i));
    at += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(position, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  out.setAttribute("color", new THREE.BufferAttribute(color, 3));
  out.setAttribute("shine", new THREE.BufferAttribute(shine, 3));
  out.setAttribute("coat", new THREE.BufferAttribute(coats, 1));
  out.setIndex(index);
  return out;
}

/** The meshes that move together with `group`: all of them, except those under one of the other joints. */
export function partsOf(group: THREE.Object3D, joints: ReadonlySet<THREE.Object3D>): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const visit = (o: THREE.Object3D): void => {
    if (o !== group && joints.has(o)) return;
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
    o.children.forEach(visit);
  };
  visit(group);
  return out;
}

/** Replaces the solid parts of every joint with one or two meshes: a candidate drops from about forty draw calls to ten. */
export function bakeJoints(joints: readonly THREE.Object3D[]): void {
  const all = new Set(joints);
  for (const group of joints) {
    const solid = partsOf(group, all).filter((m) => !(m.material as THREE.Material).transparent);
    for (const [side, material] of [[THREE.FrontSide, BAKED], [THREE.DoubleSide, BAKED_THIN]] as const) {
      const list = solid.filter((m) => (m.material as THREE.Material).side === side);
      if (list.length === 0) continue;
      const mesh = new THREE.Mesh(bake(list, group), material);
      mesh.castShadow = list.some((m) => m.castShadow);
      for (const m of list) {
        m.removeFromParent();
        m.geometry.dispose();
      }
      group.add(mesh);
    }
  }
}
