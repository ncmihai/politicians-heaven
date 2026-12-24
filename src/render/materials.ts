import * as THREE from "three";
import { INK } from "./palette";

// 3-step toon gradient texture ported from dragon-arena/src/utils.js
const gradientMap = (() => {
  const data = new Uint8Array([90, 170, 255]);
  const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
})();

type ToonExtra = THREE.MeshToonMaterialParameters;

function cachedToon(defines: Record<string, string>): (color: string, extra?: ToonExtra) => THREE.MeshToonMaterial {
  const cache = new Map<string, THREE.MeshToonMaterial>();
  const make = (color: string, extra: ToonExtra): THREE.MeshToonMaterial => {
    const mat = new THREE.MeshToonMaterial({ color, gradientMap, ...extra });
    mat.defines = { ...mat.defines, ...defines };
    return mat;
  };
  return (color, extra) => {
    if (extra && Object.keys(extra).length > 0) return make(color, extra);
    let mat = cache.get(color);
    if (!mat) cache.set(color, (mat = make(color, {})));
    return mat;
  };
}

/** Scenery: shadows are printed as dots. */
export const toon = cachedToon({});
/** Characters and small things in a fight: a plain second tone, so a horde stays easy to read. */
export const figure = cachedToon({ FLAT_INK: "" });
/** Figures melted into one shape per joint, with their colours in the vertices (see bake in rig.ts). The second has two sides. */
const baked = (side: THREE.Side, more: Record<string, string> = {}): THREE.MeshToonMaterial => {
  const mat = new THREE.MeshToonMaterial({ gradientMap, vertexColors: true, side });
  mat.defines = { ...mat.defines, FLAT_INK: "", BAKED: "", ...more };
  return mat;
};
export const BAKED = baked(THREE.FrontSide);
export const BAKED_THIN = baked(THREE.DoubleSide);
const RED_INK = baked(THREE.FrontSide, { RED_INK: "" });
const RED_INK_THIN = baked(THREE.DoubleSide, { RED_INK: "" });

/** Dresses a figure for the photograph on the front page: in red, white and navy only. Returns what undoes it. */
export function inRedInk(root: THREE.Object3D): () => void {
  const undo: (() => void)[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.material === BAKED || m.material === BAKED_THIN)) {
      const own = m.material;
      m.material = own === BAKED ? RED_INK : RED_INK_THIN;
      undo.push(() => (m.material = own));
    } else if (o.visible && ((o as THREE.Sprite).isSprite || (m.isMesh && (m.material as THREE.Material).transparent))) {
      // Rings, names and speech stay out of the picture
      o.visible = false;
      undo.push(() => (o.visible = true));
    }
  });
  return () => undo.forEach((f) => f());
}
/** The ground: a fine row of dots that shows you moving. */
export const paving = cachedToon({ PAPER_GRID: "" });

const vertexInked = (defines: Record<string, string>): THREE.MeshToonMaterial => {
  const mat = new THREE.MeshToonMaterial({ gradientMap, vertexColors: true });
  mat.defines = { ...mat.defines, ...defines };
  return mat;
};
/** What a Pen draws (see meshPen.ts). Houses: they shrink for the view from above and open a window in front of the player. */
export const HOUSES = vertexInked({ CITY: "", TALL: "" });
/** Their shadows have to shrink with them. */
export const HOUSE_SHADOWS = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
HOUSE_SHADOWS.defines = { TALL: "" };
/** Streets and yards, with the river cut out of them; and what crosses the river: boulevards, rails. */
export const GROUND = vertexInked({ PAPER_GRID: "", RIVERBED: "" });
export const DECKS = vertexInked({ PAPER_GRID: "" });

/** Module-level shared geometries so hundreds of enemies and props allocate zero new GPU buffers. */
export const SHARED_GEO = {
  sphere: new THREE.SphereGeometry(1, 14, 10),
  sphereLow: new THREE.SphereGeometry(1, 10, 8),
  box: new THREE.BoxGeometry(1, 1, 1),
  cylinder: new THREE.CylinderGeometry(1, 1, 1, 10),
  cylinder8: new THREE.CylinderGeometry(1, 1, 1, 8),
  cone: new THREE.ConeGeometry(1, 1, 8),
  cone4: new THREE.ConeGeometry(1, 1, 4),
  octa: new THREE.OctahedronGeometry(1, 0),
  torus: new THREE.TorusGeometry(1, 0.25, 6, 16),
  shadowDisc: new THREE.CircleGeometry(1, 16),
  ring: new THREE.RingGeometry(0.78, 1.0, 28),
  thinRing: new THREE.RingGeometry(0.95, 1.0, 48),
};

export const SHARED_MAT = {
  shadowBlob: new THREE.MeshBasicMaterial({
    color: INK.navy,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  }),
  hitFlash: new THREE.MeshBasicMaterial({ color: "#ffffff" }),
  windowGlow: new THREE.MeshBasicMaterial({ color: "#fff3bd" }),
  headlight: new THREE.MeshBasicMaterial({ color: "#fff4c2" }),
  taillight: new THREE.MeshBasicMaterial({ color: "#ff4747" }),
  lampGlow: new THREE.MeshBasicMaterial({ color: "#ffe69e" }),
  fireGlow: new THREE.MeshBasicMaterial({ color: "#ff8c38" }),
  fireCore: new THREE.MeshBasicMaterial({ color: "#ffe57a" }),
  tire: figure("#262230"),
  windshield: figure("#5a708a"),
  goldTrim: figure("#ffd45c", { emissive: "#d48a18", emissiveIntensity: 0.45 }),
  chestWood: figure("#c4702f"),
  darkTrim: figure("#2b2235"),
  white: figure("#ffffff"),
  dark: figure("#1d1d2b"),
};

/** Canvas billboard text sprite (used for Șoșoacă's "AAAAAAAA!" and player nameplates). */
export function makeTextSprite(text: string, color: string = INK.yellow, stroke: string = INK.navy): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const size = text.length > 13 ? 46 : text.length > 10 ? 54 : 66;
    ctx.font = `900 ${size}px "Anybody", Impact, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 14;
    ctx.lineJoin = "round";
    ctx.strokeStyle = stroke;
    ctx.strokeText(text, 256, 68, 480);
    ctx.fillStyle = color;
    ctx.fillText(text, 256, 68, 480);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 10;
  return sprite;
}
