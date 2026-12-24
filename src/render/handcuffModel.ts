import * as THREE from "three";
import { figure, SHARED_GEO } from "./materials";
import { part } from "./person";
import { joint } from "./rig";

/** Steel handcuffs with angel wings and a halo, looking for wrists. Posed by horde.ts, like the rest of the crowd. */
export interface HandcuffFigure {
  root: THREE.Group;
  /** Hovers at chest height. */
  rig: THREE.Group;
  /** Half of the pair each; they snap shut on you. */
  cuffs: readonly [THREE.Group, THREE.Group];
  wings: readonly [THREE.Group, THREE.Group];
  halo: THREE.Group;
  coat: THREE.Material;
  castShadow: boolean;
}

const STEEL_MAT = figure("#c4ced9");
const CHAIN_MAT = figure("#687484");
const WING_MAT = figure("#fff7e0", { emissive: "#ffe4a0", emissiveIntensity: 0.35 });
const HALO_MAT = figure("#ffd859", { emissive: "#ffae19", emissiveIntensity: 0.8 });

export const HANDCUFF_HEIGHT = 1.65;

export function buildHandcuffFigure(): HandcuffFigure {
  const { box, torus } = SHARED_GEO;
  const root = new THREE.Group();
  const rig = joint(root, 0, HANDCUFF_HEIGHT, 0);
  const cuffs = ([-1, 1] as const).map((side) =>
    joint(rig, side * 0.1, 0.12, 0, part(torus, STEEL_MAT, side * 0.42, 0, 0, 0.32, 0.32, 0.28), part(box, CHAIN_MAT, side * 0.22, 0.12, 0, 0.14, 0.16, 0.14), part(box, CHAIN_MAT, side * 0.085, 0.14, 0, 0.17, 0.07, 0.07)),
  );
  const wings = ([-1, 1] as const).map((side) => {
    const feathers = ([[0.34, 0.12, 0.55, 0.16], [0.58, 0.24, 0.62, 0.14], [0.44, -0.06, 0.46, 0.13]] as const).map(([x, y, w, h]) => {
      const f = part(box, WING_MAT, side * x, y, 0, w, h, 0.05);
      f.rotation.z = side * 0.28;
      return f;
    });
    const wing = joint(rig, side * 0.56, 0.1, -0.08);
    wing.add(...feathers);
    return wing;
  });
  const ring = part(torus, HALO_MAT, 0, 0, 0, 0.28, 0.28, 0.2);
  ring.rotation.x = Math.PI / 2;
  const halo = joint(rig, 0, 0.66, 0);
  halo.add(ring);
  return { root, rig, cuffs: cuffs as [THREE.Group, THREE.Group], wings: wings as [THREE.Group, THREE.Group], halo, coat: STEEL_MAT, castShadow: true };
}
