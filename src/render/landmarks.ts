import * as THREE from "three";
import { LANDMARKS, type Landmark, type LandmarkId } from "../game/city";
import { HOUSES, HOUSE_SHADOWS } from "./materials";
import { Pen } from "./meshPen";
import { INK } from "./palette";

/** The buildings everyone in Bucharest knows, cut down to the shapes you recognise them by. Fronts look to +x unless noted. */

const LIT = "#ffe9a0";
const DIM = "#9aa8dc";
const STONE = "#fff3dc";
const PALE = "#fff8ea";
const TILES = "#d98f7a";
const SLATE = "#8f9bd8";

/** Rows of windows around a box that stands on `y`. */
function windows(pen: Pen, w: number, d: number, y: number, rows: number, rowGap: number, gap: number, width: number, height: number, x = 0, z = 0): void {
  for (const [alongX, s] of [[true, 1], [true, -1], [false, 1], [false, -1]] as const) {
    const length = alongX ? w : d;
    const cols = Math.max(1, Math.floor((length - 1) / gap));
    const reach = (alongX ? d : w) / 2 + 0.04;
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < cols; i++) {
        const u = ((i + 0.5) / cols - 0.5) * (length - 0.8);
        const y0 = y + r * rowGap;
        const lit = (i * 7 + r * 5 + (alongX ? 1 : 3)) % 4 !== 0;
        const a = (u - width / 2) * s;
        const b = (u + width / 2) * s;
        const color = lit ? LIT : DIM;
        if (alongX) pen.quad(color, [x + a, y0, z + reach * s], [x + b, y0, z + reach * s], [x + b, y0 + height, z + reach * s], [x + a, y0 + height, z + reach * s], lit ? 1 : 0);
        else pen.quad(color, [x + reach * s, y0, z - a], [x + reach * s, y0, z - b], [x + reach * s, y0 + height, z - b], [x + reach * s, y0 + height, z - a], lit ? 1 : 0);
      }
    }
  }
}

function flag(pen: Pen, x: number, y: number, z: number, h: number): void {
  pen.prism("#8f9bd0", 4, x, y, z, 0.08, 0.06, h);
  [INK.blue, INK.yellow, INK.red].forEach((c, i) => pen.box(c, x, y + h - 1.1, z + 0.45 + i * 0.7, 0.06, 1.1, 0.7, 1));
}

function parliament(pen: Pen, { w, d }: Landmark): void {
  // Tiers, each set back from the one below, like the real one
  const tiers: [number, number, number, number][] = [[w, d, 0, 11], [w * 0.8, d * 0.84, 11, 7], [w * 0.58, d * 0.62, 18, 7], [w * 0.36, d * 0.42, 25, 6], [w * 0.2, d * 0.24, 31, 3]];
  for (const [tw, td, y, th] of tiers) {
    pen.box(STONE, 0, y, 0, tw, th, td);
    pen.box(PALE, 0, y + th - 0.5, 0, tw + 1, 0.8, td + 1);
    windows(pen, tw, td, y + (y === 0 ? 5.6 : 1.4), y === 0 ? 2 : 1, 2.6, 3.1, 1.3, y === 0 ? 1.7 : 3.2);
  }
  // Arches along the ground floor, the great balcony, and a row of columns on the front
  for (let i = 0; i < 15; i++) {
    const z = (i / 14 - 0.5) * (d - 5);
    pen.box(DIM, w / 2 + 0.02, 0.4, z, 0.1, 3.6, 2.1);
    pen.box(LIT, w / 2 + 0.05, 0.4, z, 0.1, 2.4, 1.3, 1);
  }
  for (let i = 0; i < 9; i++) pen.prism(PALE, 8, w / 2 + 1.6, 0, (i / 8 - 0.5) * 22, 0.6, 0.5, 9.6);
  pen.box(PALE, w / 2 + 1.4, 9.4, 0, 3.6, 1.2, 25);
  for (const z of [-15, 15]) flag(pen, w / 2 + 3, 0, z, 8);
}

/** Its front looks south, to the square. */
function victoria(pen: Pen, { w, d, h }: Landmark): void {
  pen.box(PALE, 0, 0, 0, w, h, d);
  pen.box("#c3caea", 0, h, 0, w + 0.8, 0.7, d + 0.8);
  pen.box(PALE, 0, h + 0.7, 0, w - 4, 1.6, d - 3);
  windows(pen, w, d, 5.6, 3, 3, 2.9, 1.3, 2);
  for (let i = 0; i < 15; i++) pen.box("#e4e8f8", (i / 14 - 0.5) * (w - 1.4), 0, d / 2 + 0.6, 0.8, 5, 0.9);
  pen.box("#e4e8f8", 0, 4.8, d / 2 + 0.6, w, 0.7, 1.4);
  pen.box(LIT, 0, 0.3, d / 2 + 0.05, w - 3, 3.6, 0.06, 1);
  for (const x of [-6, 0, 6]) flag(pen, x, h + 0.7, d / 2 - 1, 5);
}

function justitie(pen: Pen, { w, d, h }: Landmark): void {
  const wall = h - 3.2;
  pen.box("#f6e3c0", 0, 0, 0, w, wall, d);
  pen.box(PALE, 0, wall, 0, w + 0.8, 0.5, d + 0.8);
  pen.prism(SLATE, 4, 0, wall + 0.5, 0, w / 2, w / 2 - 2.6, 3, d / w);
  windows(pen, w, d, 1.4, 3, 2.9, 2.6, 1.1, 1.9);
  // The entrance: columns, statues above them, and the clock
  pen.box("#fff3dc", w / 2 + 1, 0, 0, 2.4, 9.2, 13);
  for (let i = 0; i < 6; i++) {
    const z = (i - 2.5) * 2.2;
    pen.prism(PALE, 8, w / 2 + 2.6, 0.6, z, 0.42, 0.36, 6.4);
    pen.box("#c3caea", w / 2 + 2.4, 7.4, z, 0.6, 1.5, 0.6);
  }
  pen.box(PALE, w / 2 + 2, 6.9, 0, 2.2, 0.5, 13.6);
  for (let s = 0; s < 3; s++) pen.box("#e4e8f8", w / 2 + 2.8 + s * 0.5, 0, 0, 1.4, 0.6 - s * 0.2, 14);
  pen.prism(PALE, 16, w / 2 + 2, 9.4, 0, 1.5, 1.5, 0.4);
  pen.box(INK.navy, w / 2 + 2.25, 10, 0, 0.1, 1.8, 1.8).box("#ffffff", w / 2 + 2.3, 10.2, 0, 0.1, 1.4, 1.4, 1);
}

function gara(pen: Pen, { w, d, h }: Landmark): void {
  pen.box("#f3dfc0", 0, 0, 0, w, h - 2, d);
  pen.box(PALE, 0, h - 2, 0, w + 0.8, 0.6, d + 0.8);
  pen.box(SLATE, 0, h - 1.4, 0, w - 2, 1.2, d - 3);
  windows(pen, w, d, 5, 1, 3, 2.8, 1.5, 2.4);
  // The portico with the clock, on the side of the platforms
  pen.box(PALE, w / 2 + 1.6, 7, 0, 4, 1.6, 20);
  pen.prism(PALE, 3, w / 2 + 1.6, 8.6, 0, 0.1, 0.1, 0.1);
  for (let i = 0; i < 6; i++) pen.prism(PALE, 8, w / 2 + 3, 0, (i - 2.5) * 3.4, 0.6, 0.5, 7);
  pen.box(LIT, w / 2 + 0.05, 0.3, 0, 0.08, 5, 17, 1);
  pen.box(INK.navy, w / 2 + 3.7, 7.2, 0, 0.1, 1.7, 1.7).box("#ffffff", w / 2 + 3.75, 7.4, 0, 0.1, 1.3, 1.3, 1);
  // The platform with its roof
  pen.box("#e4e8f8", w / 2 + 8, 0, 0, 5, 0.1, d + 24);
  for (let i = 0; i < 7; i++) pen.prism("#8f9bd0", 5, w / 2 + 8, 0, (i / 6 - 0.5) * (d + 16), 0.14, 0.14, 4.4);
}

/** A market hall with a barrel roof; its stalls look west, to the square. */
function obor(pen: Pen, { w, d, h }: Landmark): void {
  pen.box("#e9edf9", 0, 0, 0, w, h - 3, d);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (i / n);
    const b = Math.PI * ((i + 1) / n);
    const p = (t: number, x: number): [number, number, number] => [x, h - 3 + Math.sin(t) * 4, (-Math.cos(t) * (d + 1)) / 2];
    pen.quad(i % 2 ? "#c3caea" : SLATE, p(b, -w / 2 - 0.5), p(b, w / 2 + 0.5), p(a, w / 2 + 0.5), p(a, -w / 2 - 0.5));
    for (const s of [-1, 1]) {
      const x = s * (w / 2 + 0.3);
      if (s > 0) pen.quad(PALE, [x, h - 3, 0], p(a, x), p(b, x), [x, h - 3, 0]);
      else pen.quad(PALE, [x, h - 3, 0], p(b, x), p(a, x), [x, h - 3, 0]);
    }
  }
  windows(pen, w, d, 3.6, 1, 3, 3, 2, 1.8);
  [INK.red, INK.yellow, "#3f9d6d", INK.blue].forEach((c, i) => {
    const z = (i - 1.5) * 4.6;
    pen.box("#d3b290", -w / 2 - 1.6, 0, z, 1.6, 1, 3.6);
    pen.box(c, -w / 2 - 1.8, 2.5, z, 2.8, 0.24, 4.2);
    for (const k of [-1, 0, 1]) pen.blob(["#e8604a", "#f7d98a", "#9cc76a"][(i + k + 3) % 3]!, -w / 2 - 1.7, 1.15, z + k, 0.42, 0.34, 0.42);
    for (const k of [-1.9, 1.9]) pen.prism("#8f9bd0", 4, -w / 2 - 3, 0, z + k, 0.06, 0.06, 2.5);
  });
}

function cotroceni(pen: Pen, { w, d, h }: Landmark): void {
  const wall = h - 3.4;
  pen.box(PALE, 0, 0, 0, w, wall, d);
  pen.prism(TILES, 4, 0, wall, 0, w / 2 + 0.6, w / 2 - 4, 3, d / w);
  windows(pen, w, d, 1.2, 2, 3.2, 2.7, 1.2, 1.9);
  for (const z of [-d / 2 + 2, d / 2 - 2]) {
    pen.box(PALE, w / 2 - 1, 0, z, 5, wall + 2.4, 5);
    pen.prism(TILES, 4, w / 2 - 1, wall + 2.4, z, 3, 0.02, 3.6);
  }
  for (let i = 0; i < 5; i++) pen.prism(PALE, 8, w / 2 + 1.4, 0, (i - 2) * 2.4, 0.4, 0.34, 4.4);
  pen.box(PALE, w / 2 + 1.2, 4.4, 0, 2.6, 0.7, 12.6);
  flag(pen, w / 2 - 1, wall + 5, 0, 4);
}

/** Five tall arches of red granite over a flame. */
function mausoleu(pen: Pen, { w, h }: Landmark): void {
  const GRANITE = "#cf7a68";
  pen.prism("#c3caea", 16, 0, 0, 0, w / 2 + 3, w / 2 + 3, 0.4);
  pen.prism("#2b3a9c", 16, 0, 0.4, 0, w / 2, w / 2 - 0.4, 2.8);
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    const r = w / 2 - 1.2;
    const px = Math.sin(a) * r;
    const pz = Math.cos(a) * r;
    const tx = Math.cos(a) * 1.5;
    const tz = -Math.sin(a) * 1.5;
    for (const s of [-1, 1]) pen.prism(GRANITE, 5, px + tx * s, 3, pz + tz * s, 0.62, 0.36, h - 5);
    pen.prism(GRANITE, 6, px, h - 2.4, pz, 1.9, 1.1, 2);
  }
  pen.prism(INK.yellow, 6, 0, 3.2, 0, 0.9, 0.02, 2.6);
}

function patriarhie(pen: Pen, { w, d, h }: Landmark): void {
  pen.box(PALE, 0, 0, 0, w, 6.4, d);
  pen.prism(SLATE, 4, 0, 6.4, 0, w / 2 + 0.4, w / 2 - 2, 1.4, d / w);
  windows(pen, w, d, 1.8, 1, 3, 2.4, 0.8, 3);
  for (const [x, z, r, t] of [[0, 3.4, 1.7, h - 7], [-2.6, -4, 1.2, h - 8.4], [2.6, -4, 1.2, h - 8.4]] as const) {
    pen.prism(PALE, 8, x, 7.4, z, r, r, t - 1.6);
    pen.blob(SLATE, x, 5.8 + t, z, r * 1.15, 1.2, r * 1.15);
    pen.box("#e0a800", x, 7 + t, z, 0.12, 1.2, 0.12, 1).box("#e0a800", x, 7.5 + t, z, 0.6, 0.12, 0.12, 1);
  }
}

/** Not a castle: a water tower dressed as one. */
function tepes(pen: Pen, { w, d, h }: Landmark): void {
  const BRICK = "#d3a08c";
  pen.box(BRICK, 0, 0, 0, w, h * 0.6, d);
  pen.prism(BRICK, 8, w * 0.2, h * 0.6, 0, 2, 2, h * 0.4);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    const u = ((i + 0.5) / 4 - 0.5) * w;
    pen.box(BRICK, u, h * 0.6, (s * (d - 0.8)) / 2, 1.1, 1, 0.8).box(BRICK, (s * (w - 0.8)) / 2, h * 0.6, u, 0.8, 1, 1.1);
  }
  windows(pen, w, d, 1.8, 1, 3, 2.4, 0.7, 2);
}

const DRAW: Record<LandmarkId, (pen: Pen, l: Landmark) => void> = { parlament: parliament, victoria, justitie, gara, obor, cotroceni, mausoleu, patriarhie, tepes };

function draw(l: Landmark): THREE.BufferGeometry {
  const pen = new Pen();
  pen.origin(0, 0);
  DRAW[l.id](pen, l);
  return pen.geometry();
}

/** Closer than this the Parliament is simply where it stands. */
const PALACE_NEAR = 95;

export class Landmarks {
  readonly group = new THREE.Group();
  private readonly palace: THREE.Mesh;
  private readonly palaceInk: THREE.MeshToonMaterial;
  private readonly palaceAt: Landmark;

  constructor() {
    for (const l of LANDMARKS) {
      const mesh = new THREE.Mesh(draw(l), HOUSES);
      mesh.position.set(l.x, 0, l.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = HOUSE_SHADOWS;
      // Hills raise them past what the camera thinks they reach
      mesh.geometry.boundingSphere!.radius += 12;
      this.group.add(mesh);
    }
    this.palaceAt = LANDMARKS.find((l) => l.id === "parlament")!;
    this.palace = this.group.children[LANDMARKS.indexOf(this.palaceAt)] as THREE.Mesh;
    this.palaceInk = HOUSES.clone() as THREE.MeshToonMaterial;
    this.palaceInk.defines = { ...HOUSES.defines };
    this.palaceInk.fog = false;
    this.palace.material = this.palaceInk;
    this.palace.frustumCulled = false;
  }

  /**
   * The Parliament can be seen from anywhere, so you always know where the run ends. Far away it is drawn closer but
   * smaller, which looks the same, and its colours fade into the paper.
   */
  sync(camera: THREE.Vector3, paper: THREE.Color, foggy: boolean): void {
    const dx = this.palaceAt.x - camera.x;
    const dz = this.palaceAt.z - camera.z;
    const distance = Math.hypot(dx, dz);
    const k = distance > PALACE_NEAR ? PALACE_NEAR / distance : 1;
    this.palace.scale.setScalar(k);
    this.palace.position.set(camera.x + dx * k, camera.y * (1 - k), camera.z + dz * k);
    this.palace.castShadow = k === 1;
    const fade = foggy ? Math.min(0.72, Math.max(0, (distance - 45) / 190)) : 0;
    this.palaceInk.color.setScalar(1 - fade);
    this.palaceInk.emissive.copy(paper).multiplyScalar(fade);
  }
}
