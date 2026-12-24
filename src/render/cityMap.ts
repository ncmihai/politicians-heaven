import { BRIDGES, EDGE, HILLS, LAKE, LANDMARKS, METRO, PLACES, RAIL, RIVER, RIVER_HALF, ROADS, ROAD_HALF, STATIONS, type PlaceId, type Spot } from "../game/city";
import { ENEMY_ARCHETYPES } from "../game/director";
import { TICKET } from "../game/places";
import type { RunState } from "../game/types";
import { generateChunk } from "../game/worldGen";
import { INK } from "./palette";

/** The map on TAB: the city as it really is in this run, houses included, with what is still open on it. */

/** Pixels per metre of the drawing itself; the page scales it to the screen. */
const SCALE = 2;
const PAD = 26;
export const MAP_W = Math.round((EDGE.rx * 2 + PAD * 2) * SCALE);
export const MAP_H = Math.round((EDGE.rz * 2 + PAD * 2) * SCALE);

const X = (x: number): number => (x - EDGE.x + EDGE.rx + PAD) * SCALE;
const Y = (z: number): number => (z - EDGE.z + EDGE.rz + PAD) * SCALE;

const GROUND: Record<string, string> = { parc: "#cfe6a4", padure: "#bfd9c8", vile: "#eef2da", blocuri: "#f1ece2", birouri: "#e6ecfb" };
const HOUSE: Record<string, string> = { house: "#c9d1ee", tower: "#aebcf0", slab: "#d3cfe0", cottage: "#ead0c4", garage: "#dfe3ee", kiosk: "#ffe9a0" };

function line(ctx: CanvasRenderingContext2D, points: readonly Spot[], color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width * SCALE;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(X(p.x), Y(p.z)) : ctx.lineTo(X(p.x), Y(p.z))));
  ctx.stroke();
}

const BLOCKS: [number, number][] = [];
for (let cx = -5; cx <= 15; cx++) for (let cz = -10; cz <= 17; cz++) BLOCKS.push([cx, cz]);

/** Builds the city ahead of time, one block a frame: neither the map nor new streets have to wait for it later. */
export function buildAhead(seed: number, players: number, frame: number): void {
  const at = BLOCKS[frame];
  if (at) generateChunk(seed, at[0], at[1], players);
}

/** What does not change during a run. Drawn once: it asks the generator for every block of the city. */
export function drawCity(seed: number, players: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = MAP_W;
  canvas.height = MAP_H;
  const ctx = canvas.getContext("2d")!;
  const oval = (grow: number): void => {
    ctx.beginPath();
    ctx.ellipse(X(EDGE.x), Y(EDGE.z), (EDGE.rx + grow) * SCALE, (EDGE.rz + grow) * SCALE, 0, 0, Math.PI * 2);
  };
  oval(0);
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.clip();
  const houses: [number, number, number, number, string][] = [];
  const trees: [number, number, string][] = [];
  for (const [cx, cz] of BLOCKS) {
    const chunk = generateChunk(seed, cx, cz, players);
    const ground = GROUND[chunk.biome];
    if (ground) {
      ctx.fillStyle = ground;
      ctx.fillRect(X(cx * 32 - 16), Y(cz * 32 - 16), 32 * SCALE + 1, 32 * SCALE + 1);
    }
    for (const p of chunk.props) {
      const color = HOUSE[p.kind];
      if (color) houses.push([p.x, p.z, p.w, p.d, color]);
      else if (p.kind === "tree" || p.kind === "pine") trees.push([p.x, p.z, p.kind === "tree" ? "#93bd5c" : "#6d9c84"]);
    }
  }
  for (const h of HILLS) {
    ctx.strokeStyle = "rgb(20 32 107 / 0.35)";
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.ellipse(X(h.x), Y(h.z), h.rx * (1 - k * 0.13) * SCALE, h.rz * (1 - k * 0.13) * SCALE, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  line(ctx, RIVER, INK.navy, RIVER_HALF * 2 + 2);
  line(ctx, RIVER, "#9fb4f2", RIVER_HALF * 2);
  ctx.fillStyle = "#9fb4f2";
  ctx.strokeStyle = INK.navy;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(X(LAKE.x), Y(LAKE.z), LAKE.rx * SCALE, LAKE.rz * SCALE, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  for (const r of ROADS) line(ctx, r.points, INK.navy, ROAD_HALF * 2 + 1.6);
  for (const r of ROADS) line(ctx, r.points, "#ffe9a6", ROAD_HALF * 2);
  const rail = [{ x: RAIL.x, z: RAIL.fromZ }, { x: RAIL.x, z: RAIL.toZ }];
  line(ctx, rail, INK.navy, 2.4);
  ctx.setLineDash([7, 7]);
  ctx.lineCap = "butt";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.4 * SCALE;
  ctx.beginPath();
  ctx.moveTo(X(RAIL.x), Y(RAIL.fromZ));
  ctx.lineTo(X(RAIL.x), Y(RAIL.toZ));
  ctx.stroke();
  ctx.setLineDash([]);
  for (const b of BRIDGES) {
    ctx.save();
    ctx.translate(X(b.x), Y(b.z));
    ctx.rotate(Math.atan2(b.dz, b.dx));
    ctx.fillStyle = INK.navy;
    for (const s of [-1, 1]) ctx.fillRect(-b.half * SCALE, (s * (b.width + 0.6) - 0.6) * SCALE, b.half * 2 * SCALE, 1.2 * SCALE);
    ctx.restore();
  }
  ctx.strokeStyle = INK.navy;
  ctx.lineWidth = 1.2;
  for (const [x, z, w, d, color] of houses) {
    ctx.fillStyle = color;
    ctx.fillRect(X(x - w / 2), Y(z - d / 2), w * SCALE, d * SCALE);
    ctx.strokeRect(X(x - w / 2), Y(z - d / 2), w * SCALE, d * SCALE);
  }
  for (const [x, z, color] of trees) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(X(x), Y(z), 2.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = INK.navy;
  for (const l of LANDMARKS) ctx.fillRect(X(l.x - l.w / 2), Y(l.z - l.d / 2), l.w * SCALE, l.d * SCALE);
  ctx.restore();
  ctx.strokeStyle = INK.navy;
  ctx.lineWidth = 6;
  oval(0);
  ctx.stroke();
  ctx.lineWidth = 2;
  oval(5);
  ctx.stroke();
  return canvas;
}

const FONT = '"Familjen Grotesk", sans-serif';

function label(ctx: CanvasRenderingContext2D, x: number, y: number, title: string, note: string, back: string, ink: string): void {
  ctx.font = `700 33px ${FONT}`;
  const w1 = ctx.measureText(title).width;
  ctx.font = `600 27px ${FONT}`;
  const w = Math.max(w1, ctx.measureText(note).width) + 22;
  const h = note ? 74 : 44;
  const left = Math.max(4, Math.min(MAP_W - w - 4, x - w / 2));
  ctx.fillStyle = back;
  ctx.fillRect(left, y, w, h);
  ctx.strokeStyle = INK.navy;
  ctx.lineWidth = 3;
  ctx.strokeRect(left, y, w, h);
  ctx.fillStyle = ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 33px ${FONT}`;
  ctx.fillText(title, left + 11, y + 34);
  if (!note) return;
  ctx.font = `600 27px ${FONT}`;
  ctx.fillText(note, left + 11, y + 64);
}

function badge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, text: string, ink: string): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = INK.navy;
  ctx.lineWidth = 4;
  ctx.stroke();
  if (!text) return;
  ctx.fillStyle = ink;
  ctx.font = `800 ${Math.round(r * 1.15)}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 1);
}

/** What the place is worth to this player now; null once it has nothing left to give. */
function gift(state: RunState, id: PlaceId, visited: readonly PlaceId[]): string | null {
  if (id === "carol") return state.places.grillUsed ? null : PLACES.carol.gives;
  if (id === "alba") return state.places.shellGames >= 3 ? null : PLACES.alba.gives;
  return visited.includes(id) ? null : PLACES[id].gives;
}

/** The living part of the map: stations, gifts, metro, and everyone on the team. */
export function drawMap(ctx: CanvasRenderingContext2D, city: HTMLCanvasElement, state: RunState, localId: string): void {
  ctx.clearRect(0, 0, MAP_W, MAP_H);
  ctx.drawImage(city, 0, 0);
  const me = state.players[localId];
  const tp = state.teleporter;

  for (const m of METRO) badge(ctx, X(m.x), Y(m.z), 13, INK.blue, "M", "#ffffff");
  for (const place of Object.values(PLACES)) {
    const gives = gift(state, place.id, me?.visited ?? []);
    badge(ctx, X(place.x), Y(place.z), 12, gives ? INK.yellow : "#ffffff", gives ? "" : "✓", INK.navy);
    if (gives) label(ctx, X(place.x) + (place.id === "alba" ? -190 : place.id === "ordonanta" ? -150 : 0), Y(place.z) + (place.id === "ordonanta" ? -96 : place.id === "alba" ? -34 : 18), place.id === "alba" ? "Cocalarii" : place.name, gives, "#fff6cf", INK.navy);
  }

  for (const s of Object.values(STATIONS)) {
    const won = state.voted.includes(s.id);
    const mine = tp.chosen && tp.station === s.id;
    const open = mine || (!tp.chosen && state.open.includes(s.id));
    const x = X(s.x);
    const y = Y(s.z);
    ctx.lineWidth = 5;
    ctx.strokeStyle = open ? INK.red : INK.navy;
    ctx.beginPath();
    ctx.arc(x, y, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = open ? INK.red : won ? INK.navy : "#ffffff";
    ctx.fillRect(x - 15, y - 15, 30, 30);
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK.navy;
    ctx.strokeRect(x - 15, y - 15, 30, 30);
    const note = won ? "votat" : open ? ENEMY_ARCHETYPES[s.boss].name : s.id === "parlament" ? "la final: Ion Iliescu" : "secție închisă";
    label(ctx, x, y + 40, s.name, note, open ? INK.red : won ? INK.navy : "#ffffff", won ? "#ffffff" : INK.navy);
  }

  for (const f of tp.chosen && !tp.activated ? tp.files : []) badge(ctx, X(f.x), Y(f.z), 9, INK.yellow, "", INK.navy);
  for (const id of state.playerOrder) {
    const p = state.players[id];
    if (!p) continue;
    ctx.save();
    ctx.translate(X(p.x), Y(p.z));
    ctx.rotate(Math.atan2(Math.sin(p.yaw), -Math.cos(p.yaw)));
    if (id === localId) ctx.scale(1.6, 1.6);
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(17, 18);
    ctx.lineTo(0, 9);
    ctx.lineTo(-17, 18);
    ctx.closePath();
    ctx.fillStyle = id === localId ? INK.yellow : p.accentColor;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK.navy;
    ctx.stroke();
    ctx.restore();
  }
}

/** What to do next, in words, for the side of the map. */
export function mapAdvice(state: RunState): { title: string; text: string } {
  const tp = state.teleporter;
  if (tp.chosen) return { title: STATIONS[tp.station].name, text: `Ai ales. Aici te așteaptă ${ENEMY_ARCHETYPES[tp.bossKind].name}.` };
  if (state.open.length === 1) return { title: "Urcă la Parlament", text: "Ai câștigat două cartiere. Mai e doar Ion Iliescu." };
  const left = state.voted.length === 0 ? "două cartiere" : "încă un cartier";
  return { title: "Alege un cartier", text: `Câștigă ${left}, apoi urci la Parlament. Te înscrii la urna din cartier, cu F.` };
}

export const METRO_NOTE = `mergi oriunde pe linie, cu ${TICKET} aur`;
