import * as THREE from "three";

// 3-step toon gradient texture ported from dragon-arena/src/utils.js
const gradientMap = (() => {
  const data = new Uint8Array([90, 170, 255]);
  const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
})();

const toonCache = new Map<string, THREE.MeshToonMaterial>();

export function toon(color: string, extra: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  const hasExtra = Object.keys(extra).length > 0;
  if (!hasExtra) {
    const cached = toonCache.get(color);
    if (cached) return cached;
    const mat = new THREE.MeshToonMaterial({ color, gradientMap });
    toonCache.set(color, mat);
    return mat;
  }
  return new THREE.MeshToonMaterial({ color, gradientMap, ...extra });
}

export function rocky(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0.04, flatShading: true });
}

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
};

export const SHARED_MAT = {
  shadowBlob: new THREE.MeshBasicMaterial({
    color: "#221333",
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  }),
  hitFlash: new THREE.MeshBasicMaterial({ color: "#fff6e5" }),
  windowGlow: new THREE.MeshBasicMaterial({ color: "#ffe18c" }),
  headlight: new THREE.MeshBasicMaterial({ color: "#fff4c2" }),
  taillight: new THREE.MeshBasicMaterial({ color: "#ff4747" }),
  lampGlow: new THREE.MeshBasicMaterial({ color: "#ffe69e" }),
  fireGlow: new THREE.MeshBasicMaterial({ color: "#ff8c38" }),
  fireCore: new THREE.MeshBasicMaterial({ color: "#ffe57a" }),
  tire: toon("#262230"),
  windshield: toon("#5a708a"),
  goldTrim: toon("#ffd45c", { emissive: "#d48a18", emissiveIntensity: 0.45 }),
  chestWood: toon("#7f4926"),
  darkTrim: toon("#2b2235"),
  white: toon("#ffffff"),
  dark: toon("#1d1d2b"),
};

/** Canvas billboard text sprite (used for Șoșoacă's "AAAAAAAA!" and player nameplates). */
export function makeTextSprite(text: string, color = "#ffd23f", stroke = "#2b163a"): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const size = text.length > 13 ? 58 : text.length > 10 ? 66 : 76;
    ctx.font = `900 ${size}px "Luckiest Guy", Impact, sans-serif`;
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
