import * as THREE from "three";
import { figure, SHARED_MAT } from "./materials";
import { joint } from "./rig";

/** Shapes with few corners: a hundred people wear them at once. */
export const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  ball: new THREE.SphereGeometry(1, 9, 7),
  knob: new THREE.SphereGeometry(1, 6, 4),
  cylinder: new THREE.CylinderGeometry(1, 1, 1, 8),
  /** Wider at the bottom, and wider at the top. */
  skirt: new THREE.CylinderGeometry(0.62, 1, 1, 9),
  bucket: new THREE.CylinderGeometry(1, 0.74, 1, 9),
  cone: new THREE.ConeGeometry(1, 1, 6),
  torus: new THREE.TorusGeometry(1, 0.22, 5, 12),
};

export const INKS = {
  dark: figure("#26222c"),
  silver: figure("#b9bfca"),
  navy: figure("#14206b"),
  skin: figure("#efc2a6"),
};

/** Somebody on two legs. The horde poses one figure of each kind over and over (see horde.ts). */
export interface PressFigure {
  root: THREE.Group;
  /** The whole figure, legs included: what leans, hops and falls. */
  rig: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  /** The right one, then the left one. */
  arms: readonly [THREE.Group, THREE.Group];
  legs: readonly [THREE.Group, THREE.Group];
  /** What they hold: a camera, a desk, a newspaper. Hangs on the body. */
  gear: THREE.Group | null;
  /** What they stand on, or what stands on their head: a scooter, a weathervane. Hangs on the whole figure. */
  prop: THREE.Group | null;
  /** The parts that flash when they are hit. */
  coat: THREE.Material;
  castShadow: boolean;
}

export function part(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

/** Something round that points ahead, like a lens. */
export function pointed(geo: THREE.BufferGeometry, mat: THREE.Material, z: number, r: number, length: number, y = 0): THREE.Mesh {
  const m = part(geo, mat, 0, y, z, r, length, r);
  m.rotation.x = Math.PI / 2;
  return m;
}

/** From here on, places are measured from the hips. */
export const HIPS = 0.62;
const SHOULDER = 1.2;

export interface Build {
  coat: THREE.MeshToonMaterial;
  /** Of the waist, and of the shoulders if they are wider. */
  width: number;
  shoulders?: number;
  /** From front to back. */
  depth?: number;
  /** How much of the arm the sleeve covers. */
  sleeves: number;
  trousers?: THREE.Material;
  shoes?: THREE.Material;
  hands?: THREE.Material;
  /** Thickness of arms and legs. */
  limbs?: number;
}

/** A body to dress. Every part goes where it is on somebody standing with their feet at zero. */
export class Person {
  readonly root = new THREE.Group();
  readonly rig: THREE.Group;
  readonly body: THREE.Group;
  readonly head: THREE.Group;
  readonly right: THREE.Group;
  readonly left: THREE.Group;
  readonly legs: readonly [THREE.Group, THREE.Group];

  constructor(private readonly build: Build) {
    const { coat, width, shoulders = width, depth = 0.34, sleeves, trousers = SHARED_MAT.darkTrim, shoes = INKS.dark, hands = INKS.skin, limbs = 1 } = build;
    const { box, cylinder, knob } = GEO;
    this.rig = joint(this.root, 0, 0, 0);
    this.legs = ([-0.18, 0.18] as const).map((x) =>
      joint(this.rig, x, 0.66, 0, part(cylinder, trousers, x, 0.36, 0, 0.12 * limbs, 0.6, 0.12 * limbs), part(box, shoes, x, 0.05, 0.05, 0.17, 0.11, 0.31)),
    ) as unknown as readonly [THREE.Group, THREE.Group];
    this.body = joint(this.rig, 0, HIPS, 0, part(box, coat, 0, 0.79, 0, width, 0.4, depth), part(box, coat, 0, 1.14, 0, shoulders, 0.36, depth * 1.06));
    this.head = joint(this.body, 0, 1.34 - HIPS, 0);
    const arm = (side: number): THREE.Group => {
      const a = joint(this.body, side * (shoulders * 0.5 + 0.08), SHOULDER - HIPS, 0.02);
      const long = 0.46;
      const cloth = part(cylinder, coat, 0, (-long * sleeves) / 2, 0.02, 0.1 * limbs, long * sleeves, 0.1 * limbs);
      a.add(cloth, part(knob, hands, 0, -long - 0.02, 0.02, 0.085, 0.085, 0.085));
      if (sleeves < 0.95) a.add(part(cylinder, hands, 0, -long * (sleeves + (1 - sleeves) / 2), 0.02, 0.07 * limbs, long * (1 - sleeves), 0.07 * limbs));
      return a;
    };
    this.right = arm(-1);
    this.left = arm(1);
  }

  /** On the chest or on the back. */
  wear(...parts: THREE.Object3D[]): this {
    for (const p of parts) p.position.y -= HIPS;
    this.body.add(...parts);
    return this;
  }

  /** On the head, or instead of it. */
  cap(...parts: THREE.Object3D[]): this {
    for (const p of parts) p.position.y -= 1.34;
    this.head.add(...parts);
    return this;
  }

  face(skin: THREE.Material = INKS.skin): this {
    return this.cap(part(GEO.ball, skin, 0, 1.56, 0.02, 0.28, 0.29, 0.27), ...[-0.09, 0.09].map((x) => part(GEO.knob, SHARED_MAT.dark, x, 1.58, 0.265, 0.042, 0.05, 0.03)));
  }

  hair(mat: THREE.Material, wide: number, high: number): this {
    return this.cap(part(GEO.ball, mat, 0, 1.72, -0.04, wide, high, wide * 0.94));
  }

  /** Something in their hands that moves on its own. */
  carry(x: number, y: number, z: number): THREE.Group {
    return joint(this.body, x, y - HIPS, z);
  }

  /** Something that goes with the whole figure. */
  stand(x: number, y: number, z: number): THREE.Group {
    return joint(this.rig, x, y, z);
  }

  done({ gear = null, prop = null, castShadow = false }: Partial<Pick<PressFigure, "gear" | "prop" | "castShadow">> = {}): PressFigure {
    const { root, rig, body, head, right, left, legs } = this;
    return { root, rig, body, head, arms: [right, left], legs, gear, prop, coat: this.build.coat, castShadow };
  }
}
