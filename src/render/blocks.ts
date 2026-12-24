import { HILLS, METRO, edgeShare } from "../game/city";
import type { BiomeKind, ChunkBlueprint, PropBlueprint } from "../game/types";
import { BLOCK_HALF, CHUNK_SIZE } from "../game/worldGen";
import { Pen } from "./meshPen";
import { INK } from "./palette";

/** How one square of the city looks. Everything here is drawn once per chunk, into two meshes: the ground and what stands on it. */

const LIT = "#ffe9a0";
const DIM = "#9aa8dc";
const STREET = "#d3d8ee";
const KERB = "#b4bde2";

const YARD: Record<BiomeKind, string> = {
  plaza: "#ece4d8",
  teleporter: "#ece4d8",
  centru: "#ece7ee",
  birouri: "#e3e9fa",
  blocuri: "#e2ead0",
  vile: "#dcebb8",
  parc: "#cfe6a4",
  padure: "#c5dccb",
  afara: "#f4f1e6",
};

/** The same number for the same building every time, so a wall never changes when you come back. */
function hash(x: number, z: number, i: number): number {
  const v = Math.sin(x * 12.9898 + z * 78.233 + i * 37.719) * 43758.5453;
  return v - Math.floor(v);
}

type Side = 0 | 1 | 2 | 3;

/** A flat rectangle on the wall of a box centred at the origin: `u` along the wall from its middle, `y` its foot. */
function onWall(pen: Pen, color: string, side: Side, w: number, d: number, u: number, y: number, width: number, height: number, out: number, glow = 0): void {
  const alongX = side < 2;
  const s = side % 2 === 0 ? 1 : -1;
  const reach = (alongX ? d : w) / 2 + out;
  const a = u - width / 2;
  const b = u + width / 2;
  if (alongX) pen.quad(color, [a * s, y, reach * s], [b * s, y, reach * s], [b * s, y + height, reach * s], [a * s, y + height, reach * s], glow);
  else pen.quad(color, [reach * s, y, -a * s], [reach * s, y, -b * s], [reach * s, y + height, -b * s], [reach * s, y + height, -a * s], glow);
}

const SIDES: readonly Side[] = [0, 1, 2, 3];
const SHOP_COLORS = [INK.red, INK.blue, "#e0a800", "#3f9d6d"];
const ROOFS = ["#8f9bd8", "#a3b0e0", "#c98d7c", "#9aa3c9"];

/** An old house of the centre: shops at the street, two to four floors, often with a mansard roof. */
function house(pen: Pen, p: PropBlueprint): void {
  const { x, z, w, d, h } = p;
  const roof = ROOFS[Math.floor(hash(x, z, 1) * ROOFS.length)]!;
  const mansard = hash(x, z, 2) < 0.55;
  const walls = mansard ? h - 1.6 : h;
  pen.origin(x, z);
  pen.box("#c3caea", 0, 0, 0, w + 0.2, 0.6, d + 0.2);
  pen.box(p.color, 0, 0.6, 0, w, walls - 0.6, d);
  pen.box("#fff8ea", 0, walls, 0, w + 0.5, 0.28, d + 0.5);
  if (mansard) pen.prism(roof, 4, 0, walls + 0.28, 0, w / 2 + 0.1, w / 2 - 1.1, 1.7, d / w);
  else pen.box(roof, 0, walls + 0.28, 0, w - 0.4, 0.24, d - 0.4);
  if (hash(x, z, 3) < 0.6) pen.box("#d9a48f", w * 0.24, walls + 0.4, -d * 0.2, 0.8, 1.9, 0.8);

  const floors = Math.max(1, Math.round((walls - 3.2) / 2.5));
  for (const side of SIDES) {
    const length = side < 2 ? w : d;
    const cols = Math.max(2, Math.floor(length / 2.1));
    const shop = SHOP_COLORS[Math.floor(hash(x, z, 10 + side) * SHOP_COLORS.length)]!;
    const open = hash(x, z, 20 + side) < 0.45;
    if (open) {
      onWall(pen, LIT, side, w, d, 0, 0.7, length - 1.6, 1.6, 0.03, 1);
      onWall(pen, shop, side, w, d, 0, 2.35, length - 1.1, 0.5, 0.08);
    }
    for (let f = open ? 0 : -1; f < floors; f++) {
      const y = f < 0 ? 1.2 : 3.4 + f * ((walls - 3.6) / floors);
      for (let i = 0; i < cols; i++) {
        const lit = hash(x + side, z, 40 + f * 13 + i) < 0.5;
        onWall(pen, lit ? LIT : DIM, side, w, d, ((i + 0.5) / cols - 0.5) * (length - 0.6), y, 0.95, 1.45, 0.03, lit ? 1 : 0);
      }
    }
  }
}

/** Glass and steel: every floor is a strip of windows. */
function tower(pen: Pen, p: PropBlueprint): void {
  const { x, z, w, d, h } = p;
  pen.origin(x, z);
  pen.box("#b4bde2", 0, 0, 0, w + 0.6, 0.5, d + 0.6);
  pen.box(p.color, 0, 0.5, 0, w, h - 0.5, d);
  pen.box("#8f9bd8", 0, h, 0, w - 1.2, 1.1, d - 1.2);
  const floors = Math.floor((h - 3.6) / 2.7);
  for (const side of SIDES) {
    const length = side < 2 ? w : d;
    onWall(pen, LIT, side, w, d, 0, 0.7, length - 1.2, 2.2, 0.03, 1);
    for (let f = 0; f < floors; f++) {
      const lit = hash(x + side * 3, z, f) < 0.32;
      onWall(pen, lit ? LIT : "#7f93dd", side, w, d, 0, 3.7 + f * 2.7, length - 0.7, 1.6, 0.03, lit ? 1 : 0);
    }
  }
  const sign = [INK.red, INK.yellow, INK.blue][Math.floor(hash(x, z, 5) * 3)]!;
  pen.box(sign, 0, h + 1.1, d / 2 - 0.9, w * 0.45, 1.3, 0.3, 1);
}

/** A block of flats: balconies, some closed in with whatever was at hand. */
function slab(pen: Pen, p: PropBlueprint): void {
  const { x, z, w, d, h } = p;
  pen.origin(x, z);
  pen.box(p.color, 0, 0, 0, w, h, d);
  pen.box("#b9c1e0", 0, h, 0, w + 0.3, 0.35, d + 0.3);
  pen.box("#c9cfe8", w * 0.2, h + 0.35, 0, 2.2, 1.6, 2.2);
  const floors = Math.floor((h - 0.8) / 2.6);
  for (const side of SIDES) {
    const length = side < 2 ? w : d;
    const long = length === Math.max(w, d);
    const cols = Math.max(1, Math.floor(length / 2.7));
    for (let f = 0; f < floors; f++) {
      for (let i = 0; i < cols; i++) {
        const u = ((i + 0.5) / cols - 0.5) * (length - 0.4);
        const y = 0.9 + f * 2.6;
        const kind = hash(x + side * 5, z, f * 31 + i);
        if (long && i % 2 === 0) {
          onWall(pen, kind < 0.3 ? "#c7d3f7" : kind < 0.5 ? "#f0c9a8" : "#a9b3da", side, w, d, u, y - 0.25, 2.1, 1.9, 0.05);
          onWall(pen, "#fff8ea", side, w, d, u, y - 0.25, 2.2, 0.8, 0.12);
        } else {
          const lit = kind < 0.42;
          onWall(pen, lit ? LIT : DIM, side, w, d, u, y, 1.15, 1.2, 0.03, lit ? 1 : 0);
        }
      }
    }
  }
}

function cottage(pen: Pen, p: PropBlueprint): void {
  const { x, z, w, d, h } = p;
  const wall = h * 0.62;
  pen.origin(x, z);
  pen.box("#d3b290", 0, 0, 0, w + 0.1, 0.35, d + 0.1);
  pen.box(p.color, 0, 0.35, 0, w, wall, d);
  pen.prism(p.accent ?? "#f2a48e", 4, 0, wall + 0.35, 0, w / 2 + 0.45, 0.01, h * 0.55, (d + 0.9) / (w + 0.9));
  onWall(pen, "#c9967a", 0, w, d, 0, 0.35, 0.95, 1.7, 0.04);
  for (const side of SIDES) {
    const length = side < 2 ? w : d;
    for (const s of [-1, 1]) onWall(pen, LIT, side, w, d, s * length * 0.3, 1.2, 0.8, 0.9, 0.03, 1);
  }
}

function car(pen: Pen, p: PropBlueprint): void {
  pen.origin(p.x, p.z, p.rotY);
  pen.box(p.color, 0, 0.24, 0, 2.5, 0.5, 1.24);
  pen.box(p.color, -0.12, 0.74, 0, 1.35, 0.42, 1.08);
  pen.box("#5a708a", -0.12, 0.8, 0, 1.4, 0.28, 0.92);
  for (const wx of [-0.78, 0.78]) pen.box("#2a2f55", wx, 0, 0, 0.46, 0.44, 1.3);
  for (const wz of [-0.4, 0.4]) {
    pen.box("#fff4c2", 1.24, 0.4, wz, 0.06, 0.18, 0.24, 1);
    pen.box("#ff6a5a", -1.24, 0.4, wz, 0.06, 0.18, 0.24, 1);
  }
}

/** Things that are not buildings. */
function furniture(pen: Pen, p: PropBlueprint): void {
  pen.origin(p.x, p.z, p.rotY);
  switch (p.kind) {
    case "car":
      car(pen, p);
      break;
    case "streetlamp":
      pen.prism(p.color, 5, 0, 0, 0, 0.13, 0.08, p.h);
      pen.box("#ffe69e", 0, p.h, 0, 0.5, 0.36, 0.5, 1);
      break;
    case "bench":
      pen.box("#8f9bd0", -0.6, 0, 0, 0.12, 0.42, 0.5).box("#8f9bd0", 0.6, 0, 0, 0.12, 0.42, 0.5).box(p.color, 0, 0.42, 0, 1.8, 0.12, 0.6).box(p.color, 0, 0.6, -0.26, 1.8, 0.4, 0.08);
      break;
    case "column":
      pen.box(p.color, 0, 0, 0, 1.25, 0.4, 1.25).prism(p.color, 8, 0, 0.4, 0, 0.45, 0.4, p.h - 0.7).box(p.color, 0, p.h - 0.3, 0, 1.25, 0.3, 1.25);
      break;
    case "tree":
      pen.prism("#b89a86", 5, 0, 0, 0, 0.24, 0.16, p.h * 0.55);
      pen.blob(p.color, 0, p.h * 0.72, 0, 1.25, 1.05, 1.25).blob(p.color, 0.55, p.h * 0.58, 0.35, 0.72, 0.62, 0.72);
      break;
    case "pine":
      pen.prism("#b89a86", 5, 0, 0, 0, 0.26, 0.2, p.h * 0.3);
      for (const [y, r, t] of [[0.2, 1.35, 0.4], [0.46, 1.05, 0.36], [0.7, 0.7, 0.32]] as const) pen.prism(p.color, 7, 0, p.h * y, 0, r, 0.02, p.h * t);
      break;
    case "rock":
      pen.blob(p.color, 0, p.h * 0.25, 0, p.w * 0.55, p.h * 0.75, p.d * 0.5);
      break;
    case "fence":
      for (const f of [-0.48, 0, 0.48]) pen.box(p.color, f * (p.w > p.d ? p.w : 0), 0, f * (p.w > p.d ? 0 : p.d), 0.18, p.h, 0.18);
      for (const y of [0.3, 0.7]) pen.box(p.color, 0, y, 0, p.w > p.d ? p.w : 0.1, 0.14, p.w > p.d ? 0.1 : p.d);
      break;
    case "dumpster":
      pen.box(p.color, -0.68, 0.1, 0, 1.2, 1.05, 1.15).box("#8f9bc4", -0.68, 1.15, -0.4, 1.24, 0.5, 0.12);
      pen.box(p.accent ?? "#b4bfd8", 0.68, 0.1, 0, 1.2, 1.05, 1.15).box("#8f9bc4", 0.68, 1.15, 0, 1.24, 0.12, 1.18);
      for (const [bx, bz, r] of [[-0.95, 0.76, 0.36], [-0.28, 0.82, 0.3], [0.52, 0.78, 0.28]] as const) pen.blob("#8f9bc4", bx, r * 0.7, bz, r * 1.15, r * 0.9, r);
      break;
    case "garage":
      pen.box(p.color, 0, 0, 0, p.w, p.h, p.d).box(p.accent ?? "#b9c4ec", 0, p.h, 0, p.w + 0.2, 0.2, p.d + 0.2);
      for (const u of [-1, 1]) onWall(pen, "#8fa0d8", 0, p.w, p.d, (u * p.w) / 4, 0.1, p.w / 2 - 0.5, 1.9, 0.04);
      break;
    case "kiosk":
      pen.box(p.color, 0, 0, 0, p.w, p.h - 0.4, p.d).box(p.accent ?? INK.yellow, 0, p.h - 0.4, 0, p.w + 0.8, 0.4, p.d + 0.8);
      onWall(pen, LIT, 0, p.w, p.d, 0, 1, p.w - 0.8, 1.2, 0.03, 1);
      break;
    case "roadworks": {
      const long = Math.max(p.w, p.d);
      const alongX = p.w > p.d;
      pen.floor("#c98d5a", 0, 0.13, 0, p.w * 0.94, p.d * 0.9);
      for (let i = 0; i < 4; i++) {
        const u = (i / 3 - 0.5) * (long - 0.6);
        pen.box("#8f9bd0", alongX ? u : 0, 0, alongX ? 0 : u, 0.14, 1.1, 0.14);
      }
      for (let i = 0; i < 6; i++) {
        const u = ((i + 0.5) / 6 - 0.5) * (long - 0.4);
        for (const s of [-1, 1]) pen.box(i % 2 === 0 ? INK.red : "#ffffff", alongX ? u : (s * p.w) / 2.2, 0.62, alongX ? (s * p.d) / 2.2 : u, alongX ? long / 6 : 0.08, 0.36, alongX ? 0.08 : long / 6);
      }
      pen.prism(p.color, 6, 0, 0.12, 0, 0.7, 0.05, 1.1);
      break;
    }
    default:
      break;
  }
}

const BUILDERS: Partial<Record<PropBlueprint["kind"], (pen: Pen, p: PropBlueprint) => void>> = { house, tower, slab, cottage };

export function drawBlock(pen: Pen, chunk: ChunkBlueprint): void {
  for (const p of chunk.props) (BUILDERS[p.kind] ?? furniture)(pen, p);
}

/** Flat ground needs one piece; on a hill it is cut small enough to follow it. */
function cellFor(chunk: ChunkBlueprint): number {
  const x = chunk.cx * CHUNK_SIZE;
  const z = chunk.cz * CHUNK_SIZE;
  return HILLS.some((h) => Math.hypot((x - h.x) / (h.rx + 24), (z - h.z) / (h.rz + 24)) < 1) ? 2.5 : Infinity;
}

const GREEN: ReadonlySet<BiomeKind> = new Set<BiomeKind>(["parc", "padure"]);

/** Streets around the block, the block itself with its kerb, and a crossing. Coordinates are the city's own. */
export function drawGround(pen: Pen, chunk: ChunkBlueprint): void {
  const x = chunk.cx * CHUNK_SIZE;
  const z = chunk.cz * CHUNK_SIZE;
  const cell = cellFor(chunk);
  const yard = YARD[chunk.biome];
  pen.origin(0, 0);
  if (GREEN.has(chunk.biome) || chunk.biome === "teleporter" || chunk.biome === "plaza") {
    pen.floor(GREEN.has(chunk.biome) ? yard : STREET, x, 0, z, CHUNK_SIZE, CHUNK_SIZE, cell);
    if (chunk.biome === "parc") for (const [w, d] of [[2.4, CHUNK_SIZE], [CHUNK_SIZE, 2.4]] as const) pen.floor("#f1e2bd", x, 0.03, z, w, d, cell);
  } else {
    const side = BLOCK_HALF * 2 + 1.4;
    pen.floor(STREET, x, 0, z, CHUNK_SIZE, CHUNK_SIZE, cell);
    pen.floor(KERB, x, 0.04, z, side + 0.5, side + 0.5, cell);
    pen.floor(yard, x, 0.07, z, side, side, cell);
    const at = hash(x, z, 77) < 0.5 ? -1 : 1;
    for (let i = 0; i < 5; i++) pen.floor("#ffffff", x - CHUNK_SIZE / 2 + (i - 2) * 1.15, 0.05, z + at * 9.5, 0.62, 2.6, cell);
  }
  for (const p of chunk.props) {
    if (p.kind !== "plazaTile") continue;
    pen.floor(p.color, p.x, 0.12, p.z, p.w, p.d, cell);
    if (p.accent) pen.floor(p.accent, p.x, 0.15, p.z, p.w - 1.4, p.d - 1.4, cell);
  }
}

/** Is there any ground to draw here? The edge of the map cuts through chunks, so ask their corners too. */
export function touchesCity(cx: number, cz: number): boolean {
  const x = cx * CHUNK_SIZE;
  const z = cz * CHUNK_SIZE;
  const h = CHUNK_SIZE / 2;
  return [[0, 0], [-h, -h], [h, -h], [-h, h], [h, h]].some(([dx, dz]) => edgeShare(x + dx!, z + dz!) < 1);
}

export const METRO_SIGN = "M";

/** Stairs down to the platform, with the sign above them. */
export function drawMetro(pen: Pen): void {
  for (const m of METRO) {
    pen.origin(m.x, m.z);
    pen.floor("#2b3a9c", 0, 0.14, 0, 2.2, 4.2);
    for (let i = 0; i < 5; i++) pen.floor("#8f9bd8", 0, 0.15 + i * 0.005, 1.7 - i * 0.8, 2, 0.45);
    for (const s of [-1, 1]) pen.box("#e4e8f8", s * 1.25, 0, 0, 0.25, 0.95, 4.4);
    pen.box("#e4e8f8", 0, 0, -2.2, 2.75, 0.95, 0.25);
    pen.prism("#8f9bd0", 5, 1.7, 0, 2.2, 0.1, 0.1, 3.6);
    pen.box(INK.blue, 1.7, 3.4, 2.2, 1.7, 1.7, 0.24, 1);
    // The letter, one stroke at a time, on both faces
    for (const s of [1, -1]) {
      const z = 2.2 + s * 0.14;
      const strokes: [number, number, number, number][] = [[-0.5, 3.7, 0.2, 1.1], [0.5, 3.7, 0.2, 1.1], [-0.25, 4.25, 0.24, 0.5], [0.25, 4.25, 0.24, 0.5], [0, 4.0, 0.24, 0.45]];
      for (const [u, y, w, h] of strokes) pen.box("#ffffff", 1.7 + u, y, z, w, h, 0.04, 1);
    }
  }
}
