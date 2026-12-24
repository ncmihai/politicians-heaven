import type { BiomeKind, BossKind, ObjectiveKind } from "./types";

/**
 * Bucharest, the whole map of a run. Places keep their real directions from each other, they are only closer together.
 * Metres; x grows to the east, z to the south. Gara de Nord, where everyone starts, is the origin.
 * The city itself never changes, so players get to know it. The seed changes what happens in it (see worldGen.ts).
 */

export interface Spot {
  x: number;
  z: number;
}

/** The four districts with a polling station; three of them are open in a run. */
export type DistrictId = "victoria" | "pipera" | "justitie" | "berceni";
export type StationId = DistrictId | "parlament";

export interface Station extends Spot {
  id: StationId;
  name: string;
  /** For narrow places. */
  short: string;
  /** "la Pipera", "în Berceni": the name after a preposition. */
  at: string;
  boss: BossKind;
  objective: ObjectiveKind;
}

/** Stations stand in the middle of a 32 m chunk (see worldGen.ts). */
export const STATIONS: Record<StationId, Station> = {
  victoria: { id: "victoria", name: "Palatul Victoria", short: "Victoriei", at: "la Palatul Victoria", x: 128, z: -64, boss: "mediaBoss", objective: "conference" },
  pipera: { id: "pipera", name: "Pipera", short: "Pipera", at: "în Pipera", x: 288, z: -192, boss: "influencer", objective: "signatures" },
  justitie: { id: "justitie", name: "Palatul de Justiție", short: "Justiție", at: "la Palatul de Justiție", x: 256, z: 96, boss: "justiceBoss", objective: "files" },
  berceni: { id: "berceni", name: "Berceni", short: "Berceni", at: "în Berceni", x: 320, z: 416, boss: "smecher", objective: "thieves" },
  parlament: { id: "parlament", name: "Palatul Parlamentului", short: "Parlament", at: "la Palatul Parlamentului", x: 160, z: 160, boss: "iliescu", objective: "editors" },
};
export const DISTRICTS: readonly DistrictId[] = ["victoria", "pipera", "justitie", "berceni"];
/** How far the square around a polling station reaches. */
export const DISTRICT_RADIUS = 62;

// --- The edge -----------------------------------------------------------------------------------------------------------

/** The city is an oval, like the ring road around the real one. Past it there is only paper. */
export const EDGE = { x: 160, z: 117, rx: 300, rz: 400 } as const;

/** 0 in the middle of the city, 1 on its edge. */
export function edgeShare(x: number, z: number): number {
  return Math.hypot((x - EDGE.x) / EDGE.rx, (z - EDGE.z) / EDGE.rz);
}

/** Keeps something of this radius inside the city. */
export function clampToCity(x: number, z: number, radius = 0): Spot {
  const share = edgeShare(x, z);
  const limit = 1 - (radius + 1) / EDGE.rx;
  if (share <= limit) return { x, z };
  const k = limit / share;
  return { x: EDGE.x + (x - EDGE.x) * k, z: EDGE.z + (z - EDGE.z) * k };
}

// --- Streets ------------------------------------------------------------------------------------------------------------

export interface Road {
  name: string;
  points: readonly Spot[];
}

export const ROAD_HALF = 6.5;

const at = (x: number, z: number): Spot => ({ x, z });
const UNIVERSITATE = at(176, 18);
const UNIRII = at(224, 172);

/** The boulevards; the small streets run between the blocks, on the borders of the chunks. */
export const ROADS: readonly Road[] = [
  { name: "Calea Griviței", points: [at(0, 0), STATIONS.victoria] },
  { name: "Bulevardul Aviatorilor", points: [STATIONS.victoria, at(212, -150), STATIONS.pipera] },
  { name: "Bulevardul Magheru", points: [STATIONS.victoria, UNIVERSITATE] },
  { name: "Bulevardul Brătianu", points: [UNIVERSITATE, UNIRII] },
  { name: "Șoseaua Ștefan cel Mare", points: [STATIONS.victoria, at(240, -44), at(352, -32)] },
  { name: "Bulevardul Barbu Văcărescu", points: [STATIONS.pipera, at(352, -32)] },
  { name: "Calea Moșilor", points: [at(352, -32), at(262, 40), STATIONS.justitie] },
  { name: "Splaiul Unirii", points: [STATIONS.justitie, UNIRII] },
  { name: "Bulevardul Regina Elisabeta", points: [at(0, 0), at(96, 22), UNIVERSITATE] },
  { name: "Podul Izvor", points: [at(96, 22), at(104, 112), at(150, 134), STATIONS.parlament] },
  { name: "Bulevardul Unirii", points: [STATIONS.parlament, UNIRII, at(306, 204), at(366, 236)] },
  { name: "Bulevardul Dinicu Golescu", points: [at(0, 0), at(-44, 60), at(-64, 128)] },
  { name: "Calea 13 Septembrie", points: [at(-64, 128), at(10, 206), at(96, 226), at(176, 208), UNIRII] },
  { name: "Șoseaua Mihai Bravu", points: [at(352, -32), at(402, 92), at(366, 236), at(352, 330), STATIONS.berceni] },
  { name: "Calea Șerban Vodă", points: [UNIRII, at(236, 290), STATIONS.berceni] },
  { name: "Calea Rahovei", points: [at(-64, 128), at(-46, 232), at(14, 312)] },
  { name: "Șoseaua Giurgiului", points: [at(112, 336), at(204, 392), STATIONS.berceni] },
  { name: "Bulevardul Mărășești", points: [at(96, 226), at(76, 270)] },
];

// --- Dâmbovița ----------------------------------------------------------------------------------------------------------

/** The middle of the river. It passes north of the Parliament and of the courts, like the real one. */
export const RIVER: readonly Spot[] = [
  at(-160, 34), at(-90, 58), at(-24, 72), at(56, 84), at(120, 88), at(184, 80), at(252, 60), at(312, 84), at(356, 142), at(404, 222), at(480, 318),
];
export const RIVER_HALF = 7;
/** Walking through water: this share of your speed is left. */
export const WADE_SPEED = 0.55;

/** The railway from Gara de Nord down to the old Filaret station, next to Parcul Carol. It follows a line of x. */
export const RAIL = { x: -24, half: 2.6, fromZ: -196, toZ: 428 } as const;

function distToSegment(x: number, z: number, a: Spot, b: Spot): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
}

export function distToLine(x: number, z: number, points: readonly Spot[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i++) best = Math.min(best, distToSegment(x, z, points[i]!, points[i + 1]!));
  return best;
}

export interface Bridge extends Spot {
  /** Unit vector along the road. */
  dx: number;
  dz: number;
  /** Half of its length along the road, and half of its width. */
  half: number;
  width: number;
}

function crossing(a: Spot, b: Spot, c: Spot, d: Spot): Spot | null {
  const rx = b.x - a.x;
  const rz = b.z - a.z;
  const sx = d.x - c.x;
  const sz = d.z - c.z;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? at(a.x + rx * t, a.z + rz * t) : null;
}

/** Wherever a boulevard or the railway meets the river. */
export const BRIDGES: readonly Bridge[] = (() => {
  const found: Bridge[] = [];
  const lines: { points: readonly Spot[]; width: number }[] = ROADS.map((r) => ({ points: r.points, width: ROAD_HALF }));
  lines.push({ points: [at(RAIL.x, RAIL.fromZ), at(RAIL.x, RAIL.toZ)], width: RAIL.half + 0.6 });
  for (const { points, width } of lines) {
    for (let i = 0; i + 1 < points.length; i++) {
      for (let j = 0; j + 1 < RIVER.length; j++) {
        const hit = crossing(points[i]!, points[i + 1]!, RIVER[j]!, RIVER[j + 1]!);
        if (!hit) continue;
        const len = Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.z - points[i]!.z);
        const dx = (points[i + 1]!.x - points[i]!.x) / len;
        const dz = (points[i + 1]!.z - points[i]!.z) / len;
        const rl = Math.hypot(RIVER[j + 1]!.x - RIVER[j]!.x, RIVER[j + 1]!.z - RIVER[j]!.z);
        // The more it crosses at a slant, the longer it is
        const across = Math.abs(dx * ((RIVER[j + 1]!.z - RIVER[j]!.z) / rl) - dz * ((RIVER[j + 1]!.x - RIVER[j]!.x) / rl));
        found.push({ ...hit, dx, dz, half: (RIVER_HALF + 2) / Math.max(0.4, across) + (width * Math.sqrt(1 - across * across)) / Math.max(0.4, across), width });
      }
    }
  }
  return found;
})();

export function riverDistance(x: number, z: number): number {
  return distToLine(x, z, RIVER);
}

export function onBridge(x: number, z: number, margin = 0): boolean {
  for (const b of BRIDGES) {
    const rx = x - b.x;
    const rz = z - b.z;
    if (Math.abs(rx * b.dx + rz * b.dz) <= b.half + margin && Math.abs(rx * b.dz - rz * b.dx) <= b.width + margin) return true;
  }
  return false;
}

export function inLake(x: number, z: number): boolean {
  return Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1;
}

export function inWater(x: number, z: number): boolean {
  return inLake(x, z) || (riverDistance(x, z) < RIVER_HALF && !onBridge(x, z));
}

/** How deep somebody stands in the water here, for the eyes only: shallow at the banks, up to the waist in the middle. */
export function waterDepth(x: number, z: number): number {
  if (!inWater(x, z)) return 0;
  // The water of the river lies 1.25 m under the street, that of the lake half a metre (see render/cityStatic.ts)
  if (inLake(x, z)) return Math.min(1, ((1 - Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz)) * LAKE.rz) / 1.2) * 1.3;
  return Math.min(1, (RIVER_HALF - riverDistance(x, z)) / 1.1) * 2.05;
}

// --- Hills --------------------------------------------------------------------------------------------------------------

export interface Hill extends Spot {
  rx: number;
  rz: number;
  h: number;
  /** The share of it that is flat, on top. */
  top: number;
}

/** Only for the eyes: everything is drawn higher on them, while fights stay flat, so co-op stays exact. */
export const HILLS: readonly Hill[] = [
  { x: 118, z: 172, rx: 100, rz: 74, h: 8, top: 0.62 }, // Dealul Spirii, under the Parliament
  { x: 206, z: 224, rx: 26, rz: 24, h: 4, top: 0.4 }, // Dealul Mitropoliei
  { x: -86, z: 132, rx: 58, rz: 46, h: 5, top: 0.5 }, // Cotroceni
  { x: 64, z: 348, rx: 50, rz: 34, h: 5.5, top: 0.45 }, // Filaret, in Parcul Carol
];

/** Height of the ground. The shaders have the same formula (render/terrain.ts). */
export function groundAt(x: number, z: number): number {
  let h = 0;
  for (const hill of HILLS) {
    const d = Math.hypot((x - hill.x) / hill.rx, (z - hill.z) / hill.rz);
    if (d >= 1) continue;
    const t = Math.min(1, (1 - d) / (1 - hill.top));
    h += hill.h * t * t * (3 - 2 * t);
  }
  return h;
}

// --- Buildings everyone knows --------------------------------------------------------------------------------------------

export type LandmarkId =
  | "parlament" | "victoria" | "justitie" | "gara" | "obor" | "cotroceni" | "mausoleu" | "patriarhie" | "tepes";

export interface Landmark extends Spot {
  id: LandmarkId;
  name: string;
  /** What you bump into: a box with these sides. */
  w: number;
  d: number;
  h: number;
}

export const LANDMARKS: readonly Landmark[] = [
  { id: "parlament", name: "Palatul Parlamentului", x: 110, z: 166, w: 58, d: 62, h: 34 },
  { id: "victoria", name: "Palatul Victoria", x: 110, z: -94, w: 46, d: 14, h: 15 },
  { id: "justitie", name: "Palatul de Justiție", x: 220, z: 108, w: 30, d: 34, h: 13 },
  { id: "gara", name: "Gara de Nord", x: -48, z: 0, w: 22, d: 40, h: 11 },
  { id: "obor", name: "Hala Obor", x: 388, z: -46, w: 34, d: 20, h: 9 },
  { id: "cotroceni", name: "Palatul Cotroceni", x: -92, z: 130, w: 24, d: 34, h: 11 },
  { id: "mausoleu", name: "Mausoleul", x: 64, z: 352, w: 12, d: 12, h: 21 },
  { id: "patriarhie", name: "Patriarhia", x: 206, z: 224, w: 11, d: 15, h: 13 },
  { id: "tepes", name: "Cetatea lui Țepeș", x: 100, z: 360, w: 8, d: 8, h: 11 },
];

// --- Places that give you something --------------------------------------------------------------------------------------

export type PlaceId = "ordonanta" | "obor" | "cotroceni" | "carol" | "alba";

export interface Place extends Spot {
  id: PlaceId;
  name: string;
  /** What the map says about it. */
  gives: string;
  radius: number;
}

export const PLACES: Record<PlaceId, Place> = {
  ordonanta: { id: "ordonanta", name: "Guvernul", gives: "ții piața, dai o ordonanță", x: 98, z: -77, radius: 4.5 },
  obor: { id: "obor", name: "Obor", gives: "schimbi o armă", x: 363, z: -46, radius: 3.6 },
  cotroceni: { id: "cotroceni", name: "Cotroceni", gives: "primești o grațiere", x: -72, z: 130, radius: 3.6 },
  carol: { id: "carol", name: "Parcul Carol", gives: "mici și bere: viața la loc", x: 64, z: 318, radius: 7 },
  alba: { id: "alba", name: "Berceni", gives: "alba-neagra", x: 288, z: 392, radius: 5 },
};

/** M2, the line that joins Pipera to Berceni in reality too. */
export type MetroId = "pipera" | "victoriei" | "universitate" | "unirii" | "eroii" | "berceni";

export interface MetroStop extends Spot {
  id: MetroId;
  name: string;
}

export const METRO: readonly MetroStop[] = [
  { id: "pipera", name: "Pipera", x: 256, z: -188 },
  { id: "victoriei", name: "Piața Victoriei", x: 160, z: -36 },
  { id: "universitate", name: "Universitate", x: 192, z: 8 },
  { id: "unirii", name: "Piața Unirii", x: 240, z: 160 },
  { id: "eroii", name: "Eroii Revoluției", x: 128, z: 320 },
  { id: "berceni", name: "Berceni", x: 284, z: 438 },
];
export const METRO_RADIUS = 5;

/** In Parcul Carol, in front of the hill with the mausoleum. */
export const LAKE = { x: 64, z: 292, rx: 17, rz: 8 } as const;

// --- Districts ------------------------------------------------------------------------------------------------------------

interface Area extends Spot {
  name: string;
  rx: number;
  rz: number;
  biome: BiomeKind;
}

/** First match wins: the places people know, then the neighbourhoods around them. */
const AREAS: readonly Area[] = [
  { name: "Gara de Nord", x: 0, z: 0, rx: 34, rz: 34, biome: "centru" },
  { name: "Palatul Victoria", x: 128, z: -72, rx: 46, rz: 40, biome: "centru" },
  { name: "Parcul Carol", x: 64, z: 322, rx: 54, rz: 54, biome: "parc" },
  { name: "Cișmigiu", x: 138, z: 44, rx: 26, rz: 22, biome: "parc" },
  { name: "Parcul Izvor", x: 104, z: 112, rx: 62, rz: 17, biome: "parc" },
  { name: "Dealul Spirii", x: 126, z: 168, rx: 74, rz: 60, biome: "centru" },
  { name: "Palatul de Justiție", x: 246, z: 100, rx: 48, rz: 36, biome: "centru" },
  { name: "Piața Unirii", x: 224, z: 176, rx: 34, rz: 34, biome: "centru" },
  { name: "Cotroceni", x: -72, z: 132, rx: 66, rz: 62, biome: "vile" },
  { name: "Obor", x: 352, z: -40, rx: 48, rz: 46, biome: "centru" },
  { name: "Pipera", x: 292, z: -184, rx: 100, rz: 78, biome: "birouri" },
  { name: "Berceni", x: 316, z: 410, rx: 130, rz: 96, biome: "blocuri" },
  { name: "Pădurea Băneasa", x: 130, z: -262, rx: 118, rz: 72, biome: "padure" },
  { name: "Primăverii", x: 60, z: -140, rx: 120, rz: 74, biome: "vile" },
  { name: "Floreasca", x: 236, z: -90, rx: 70, rz: 50, biome: "centru" },
  { name: "Titan", x: 420, z: 150, rx: 84, rz: 120, biome: "blocuri" },
  { name: "Rahova", x: -20, z: 300, rx: 104, rz: 130, biome: "blocuri" },
  { name: "Tineretului", x: 214, z: 300, rx: 60, rz: 66, biome: "vile" },
];

export function areaAt(x: number, z: number): { name: string; biome: BiomeKind } {
  if (edgeShare(x, z) > 1) return { name: "În afara hărții", biome: "afara" };
  for (const a of AREAS) if (Math.hypot((x - a.x) / a.rx, (z - a.z) / a.rz) <= 1) return a;
  if (edgeShare(x, z) < 0.7) return { name: "Centru", biome: "centru" };
  // The outskirts, by the side of the city they are on
  if (z > 250) return { name: "Giurgiului", biome: "blocuri" };
  if (x < 60) return { name: z < 120 ? "Giulești" : "Rahova", biome: z < 120 ? "vile" : "blocuri" };
  return z < 0 ? { name: "Colentina", biome: "vile" } : { name: "Titan", biome: "blocuri" };
}
