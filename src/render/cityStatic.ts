import * as THREE from "three";
import { BRIDGES, EDGE, LAKE, RAIL, RIVER, RIVER_HALF, ROADS, ROAD_HALF, type Spot } from "../game/city";
import { drawMetro } from "./blocks";
import { DECKS, HOUSES, HOUSE_SHADOWS } from "./materials";
import { Pen } from "./meshPen";
import { INK } from "./palette";

/** Everything that runs through the whole city and never changes: boulevards, the river with its bridges, the railway, the edge. */

const ASPHALT = "#b9c1e6";
const WATER = "#9fb4f2";

/** Points every few metres along a line, with the direction of the line at each. */
function along(points: readonly Spot[], step: number): { x: number; z: number; dx: number; dz: number }[] {
  const out: { x: number; z: number; dx: number; dz: number }[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / step));
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    for (let k = i === 0 ? 0 : 1; k <= n; k++) out.push({ x: a.x + (b.x - a.x) * (k / n), z: a.z + (b.z - a.z) * (k / n), dx, dz });
  }
  // At a bend, the line of the strip halves the angle, so both sides stay smooth
  for (let i = 1; i + 1 < out.length; i++) {
    const p = out[i]!;
    const q = out[i + 1]!;
    if (Math.abs(p.dx - q.dx) + Math.abs(p.dz - q.dz) < 1e-6) continue;
    const mx = p.dx + q.dx;
    const mz = p.dz + q.dz;
    const m = Math.hypot(mx, mz) || 1;
    p.dx = mx / m;
    p.dz = mz / m;
  }
  return out;
}

/** A strip of ground between two distances from a line (negative = left of it). */
function strip(pen: Pen, color: string, line: ReturnType<typeof along>, from: number, to: number, y: number): void {
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const p = (s: typeof a, off: number): [number, number, number] => [s.x - s.dz * off, y, s.z + s.dx * off];
    pen.quad(color, p(a, to), p(b, to), p(b, from), p(a, from));
  }
}

function disc(pen: Pen, color: string, x: number, z: number, r: number, y: number): void {
  const n = 14;
  for (let i = 0; i < n; i += 1) {
    const a = (i * Math.PI * 2) / n;
    const b = ((i + 1) * Math.PI * 2) / n;
    pen.quad(color, [x, y, z], [x + Math.sin(a) * r, y, z + Math.cos(a) * r], [x + Math.sin(b) * r, y, z + Math.cos(b) * r], [x, y, z]);
  }
}

function drawRoads(pen: Pen): void {
  pen.origin(0, 0);
  for (const road of ROADS) {
    const line = along(road.points, 3);
    strip(pen, "#e9ecf8", line, -ROAD_HALF, ROAD_HALF, 0.09);
    strip(pen, ASPHALT, line, -ROAD_HALF + 1.3, ROAD_HALF - 1.3, 0.115);
    for (const p of road.points) {
      disc(pen, "#e9ecf8", p.x, p.z, ROAD_HALF, 0.088);
      disc(pen, ASPHALT, p.x, p.z, ROAD_HALF - 1.3, 0.113);
    }
    const dashes = along(road.points, 1.5);
    for (let i = 2; i + 3 < dashes.length; i += 4) strip(pen, "#ffffff", dashes.slice(i, i + 2), -0.12, 0.12, 0.135);
  }
}

function drawBridges(solid: Pen): void {
  for (const b of BRIDGES) {
    solid.origin(b.x, b.z, Math.atan2(b.dx, b.dz));
    solid.box("#c9cfe8", 0, -1.1, 0, b.width * 2, 1.17, b.half * 2);
    for (const s of [-1, 1]) {
      solid.box("#fff8ea", s * (b.width - 0.15), 0.05, 0, 0.35, 0.75, b.half * 2);
      for (const e of [-1, 1]) {
        solid.box("#fff8ea", s * (b.width - 0.15), 0.05, e * (b.half - 0.4), 0.8, 1.5, 0.8);
        solid.box("#ffe69e", s * (b.width - 0.15), 1.55, e * (b.half - 0.4), 0.45, 0.4, 0.45, 1);
      }
    }
  }
}

function drawRiver(water: Pen): void {
  water.origin(0, 0);
  const line = along(RIVER, 6);
  strip(water, WATER, line, -RIVER_HALF - 0.4, RIVER_HALF + 0.4, -1.25);
  const ripples = along(RIVER, 2.4);
  for (let i = 0; i + 2 < ripples.length; i += 1) {
    const off = Math.sin(i * 2.7) * (RIVER_HALF - 1.6);
    strip(water, "#ffffff", ripples.slice(i, i + 2), off - 0.09, off + 0.09, -1.2);
  }
  // The banks: Dâmbovița runs through the city in a bed of concrete
  for (const s of [-1, 1]) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i]!;
      const b = line[i + 1]!;
      const p = (q: typeof a, y: number): [number, number, number] => [q.x - q.dz * RIVER_HALF * s, y, q.z + q.dx * RIVER_HALF * s];
      if (s > 0) water.quad("#c3cbea", p(a, -1.4), p(b, -1.4), p(b, 0.02), p(a, 0.02));
      else water.quad("#c3cbea", p(b, -1.4), p(a, -1.4), p(a, 0.02), p(b, 0.02));
    }
  }
  const n = 36;
  for (let i = 0; i < n; i++) {
    const at = (k: number, y: number, grow = 1): [number, number, number] => {
      const a = (k * Math.PI * 2) / n;
      return [LAKE.x + Math.cos(a) * LAKE.rx * grow, y, LAKE.z + Math.sin(a) * LAKE.rz * grow];
    };
    water.quad(WATER, [LAKE.x, -0.5, LAKE.z], at(i + 1, -0.5, 1.04), at(i, -0.5, 1.04), [LAKE.x, -0.5, LAKE.z]);
    water.quad("#c3cbea", at(i, -0.6), at(i + 1, -0.6), at(i + 1, 0.02), at(i, 0.02));
  }
}

function drawRails(deck: Pen, solid: Pen): void {
  deck.origin(0, 0);
  const length = RAIL.toZ - RAIL.fromZ;
  const mid = (RAIL.toZ + RAIL.fromZ) / 2;
  deck.floor("#d8cbb8", RAIL.x, 0.14, mid, RAIL.half * 2, length, 8);
  for (let z = RAIL.fromZ; z < RAIL.toZ; z += 1.6) deck.floor("#a98a6d", RAIL.x, 0.16, z, 3.6, 0.5);
  solid.origin(0, 0);
  for (const s of [-1, 1]) for (let z = RAIL.fromZ; z < RAIL.toZ; z += 16) solid.box("#7f8bc4", RAIL.x + s * 1.1, 0.14, z + 8, 0.16, 0.2, 16);
}

/** The city ends where its map ends: a printed border, and past it only paper. */
function drawEdge(pen: Pen): void {
  pen.origin(0, 0);
  const n = 220;
  const at = (i: number, off: number): [number, number, number] => {
    const a = (i * Math.PI * 2) / n;
    return [EDGE.x + Math.cos(a) * (EDGE.rx + off), 0.2, EDGE.z + Math.sin(a) * (EDGE.rz + off)];
  };
  for (let i = 0; i < n; i++) {
    pen.quad(INK.navy, at(i, -0.2), at(i + 1, -0.2), at(i + 1, 1.2), at(i, 1.2));
    pen.quad(INK.navy, at(i, 2), at(i + 1, 2), at(i + 1, 2.4), at(i, 2.4));
    pen.quad("#f4f1e6", at(i, 1.2), at(i + 1, 1.2), at(i + 1, 90), at(i, 90));
  }
}

export function buildCityStatic(): THREE.Group {
  const group = new THREE.Group();
  const add = (pen: Pen, material: THREE.Material, shadows: boolean): void => {
    const mesh = new THREE.Mesh(pen.geometry(), material);
    mesh.receiveShadow = true;
    mesh.castShadow = shadows;
    if (shadows) mesh.customDepthMaterial = HOUSE_SHADOWS;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  const deck = new Pen();
  const solid = new Pen();
  const water = new Pen();
  drawRoads(deck);
  drawEdge(deck);
  drawRails(deck, solid);
  drawBridges(solid);
  drawMetro(solid);
  drawRiver(water);
  add(deck, DECKS, false);
  add(solid, HOUSES, true);
  add(water, DECKS, false);
  return group;
}
