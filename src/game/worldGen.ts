import {
  BRIDGES, LAKE, LANDMARKS, METRO, METRO_RADIUS, PLACES, RAIL, RIVER_HALF, ROADS, ROAD_HALF, STATIONS, areaAt, distToLine, edgeShare, onBridge, riverDistance,
} from "./city";
import type { StationId } from "./city";
import { createRng, hashChunk, randRange } from "./prng";
import type { BearDenBlueprint, BiomeKind, ChestBlueprint, ChunkBlueprint, Collider, PropBlueprint } from "./types";

export const CHUNK_SIZE = 32;
export const HALF_CHUNK = CHUNK_SIZE / 2;
/** Two obstacles either leave room for the widest walker, or none at all, so nobody gets stuck between them. */
export const MIN_CORRIDOR_GAP = 4.2;
const BORDER_MARGIN = MIN_CORRIDOR_GAP / 2;
/** Small streets run along the borders of the chunks; the fronts of the houses stand this far from the middle of the block. */
export const BLOCK_HALF = 11.4;

// Pale on purpose: full colours are kept for whatever matters in a fight (see render/palette.ts)
const HOUSE_PALETTE = ["#ffe3a6", "#ffcdb8", "#fff6e2", "#cbd6f7", "#f6d9c4"];
const TOWER_PALETTE = ["#cfdcff", "#dfe6fb", "#c4d0f5"];
const SLAB_PALETTE = ["#e6e1da", "#ead9cc", "#dfe3ee", "#f1e6cf"];
const CAR_PALETTE = ["#f0988a", "#8fa8ee", "#f7d98a", "#fbf6ea", "#b9c4ec", "#f3b79a"];
const PINE_PALETTE = ["#7fae98", "#8fbca6", "#739f8b"];
const LEAF_PALETTE = ["#b3d183", "#c3da92", "#f2cb86"];

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function worldToChunk(x: number, z: number): { cx: number; cz: number } {
  return { cx: Math.floor((x + HALF_CHUNK) / CHUNK_SIZE), cz: Math.floor((z + HALF_CHUNK) / CHUNK_SIZE) };
}

const STATION_CHUNKS = new Map<string, StationId>(
  Object.values(STATIONS).map((s) => [chunkKey(s.x / CHUNK_SIZE, s.z / CHUNK_SIZE), s.id]),
);

export function biomeOfChunk(cx: number, cz: number): BiomeKind {
  if (cx === 0 && cz === 0) return "plaza";
  if (STATION_CHUNKS.has(chunkKey(cx, cz))) return "teleporter";
  return areaAt(cx * CHUNK_SIZE, cz * CHUNK_SIZE).biome;
}

export function biomeAt(x: number, z: number): BiomeKind {
  const { cx, cz } = worldToChunk(x, z);
  return biomeOfChunk(cx, cz);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function colliderGap(a: Collider, b: Collider): number {
  if (a.kind === "circle" && b.kind === "circle") {
    return Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r;
  }
  if (a.kind === "aabb" && b.kind === "aabb") {
    const dx = Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX));
    const dz = Math.max(0, Math.max(a.minZ - b.maxZ, b.minZ - a.maxZ));
    return Math.hypot(dx, dz);
  }
  const circle = a.kind === "circle" ? a : (b as Extract<Collider, { kind: "circle" }>);
  const box = a.kind === "aabb" ? a : (b as Extract<Collider, { kind: "aabb" }>);
  const cx = clamp(circle.x, box.minX, box.maxX);
  const cz = clamp(circle.z, box.minZ, box.maxZ);
  return Math.hypot(circle.x - cx, circle.z - cz) - circle.r;
}

type Box = Extract<Collider, { kind: "aabb" }>;

function boxAt(x: number, z: number, w: number, d: number, heightClass: Collider["heightClass"]): Box {
  return { kind: "aabb", minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, heightClass };
}

/** The buildings everyone knows, as walls. They cross chunk borders, so each chunk gets its own piece. */
const LANDMARK_BOXES: readonly Box[] = LANDMARKS.map((l) => boxAt(l.x, l.z, l.w, l.d, "tall"));

/** Kept free of anything you can bump into: where things happen, and the ways in and out. */
const CLEARINGS: readonly { x: number; z: number; r: number }[] = [
  ...Object.values(STATIONS).map((s) => ({ x: s.x, z: s.z, r: 18 })),
  ...Object.values(PLACES).map((p) => ({ x: p.x, z: p.z, r: p.radius + 3 })),
  ...METRO.map((m) => ({ x: m.x, z: m.z, r: 7 })),
  ...BRIDGES.map((b) => ({ x: b.x, z: b.z, r: b.half + 3 })),
  { x: 0, z: 0, r: 14 },
];

/** Can something `half` metres wide stand here without blocking a street, the river, the railway or a known place? */
export function isBuildable(x: number, z: number, halfW: number, halfD: number): boolean {
  const reach = Math.hypot(halfW, halfD);
  if (edgeShare(x, z) > 1 - (reach + 5) / 300) return false;
  // Boxes are tried at their corners, sides and middle: enough for shapes no longer than a block
  for (let ix = -1; ix <= 1; ix++) {
    for (let iz = -1; iz <= 1; iz++) {
      const px = x + ix * halfW;
      const pz = z + iz * halfD;
      if (Math.abs(px - RAIL.x) < RAIL.half + 3) return false;
      if (riverDistance(px, pz) < RIVER_HALF + 4) return false;
      if (Math.hypot((px - LAKE.x) / (LAKE.rx + 2), (pz - LAKE.z) / (LAKE.rz + 2)) < 1) return false;
      for (const road of ROADS) if (distToLine(px, pz, road.points) < ROAD_HALF + 1.2) return false;
    }
  }
  const own = boxAt(x, z, halfW * 2, halfD * 2, "low");
  for (const box of LANDMARK_BOXES) if (colliderGap(own, box) < 6) return false;
  for (const c of CLEARINGS) if (colliderGap(own, { kind: "circle", x: c.x, z: c.z, r: c.r, heightClass: "low" }) < 0) return false;
  return true;
}

/** Places where F already does something else: a chest inside one could never be opened. */
const HAS_ITS_OWN_KEY: readonly { x: number; z: number; radius: number }[] = [...Object.values(PLACES), ...METRO.map((m) => ({ ...m, radius: METRO_RADIUS }))];

/** Collects what stands in one chunk. */
class Block {
  readonly colliders: Collider[] = [];
  readonly chests: ChestBlueprint[] = [];
  readonly props: PropBlueprint[] = [];
  readonly bearDens: BearDenBlueprint[] = [];
  readonly x: number;
  readonly z: number;

  constructor(
    readonly cx: number,
    readonly cz: number,
    readonly rng: () => number,
  ) {
    this.x = cx * CHUNK_SIZE;
    this.z = cz * CHUNK_SIZE;
    const own = boxAt(this.x, this.z, CHUNK_SIZE, CHUNK_SIZE, "tall");
    for (const box of LANDMARK_BOXES) {
      const piece: Box = {
        kind: "aabb",
        minX: Math.max(own.minX, box.minX),
        maxX: Math.min(own.maxX, box.maxX),
        minZ: Math.max(own.minZ, box.minZ),
        maxZ: Math.min(own.maxZ, box.maxZ),
        heightClass: "tall",
      };
      if (piece.maxX > piece.minX && piece.maxZ > piece.minZ) this.colliders.push(piece);
    }
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rng() * list.length)]!;
  }

  private inside(c: Collider): boolean {
    const m = HALF_CHUNK - BORDER_MARGIN;
    if (c.kind === "circle") return Math.abs(c.x - this.x) + c.r <= m && Math.abs(c.z - this.z) + c.r <= m;
    return c.minX >= this.x - m && c.maxX <= this.x + m && c.minZ >= this.z - m && c.maxZ <= this.z + m;
  }

  /** Adds a wall if the way around it stays open. `against` may touch it: a car parked along a house. */
  add(c: Collider, against?: Collider): boolean {
    if (!this.inside(c)) return false;
    const halfW = c.kind === "circle" ? c.r : (c.maxX - c.minX) / 2;
    const halfD = c.kind === "circle" ? c.r : (c.maxZ - c.minZ) / 2;
    const x = c.kind === "circle" ? c.x : (c.minX + c.maxX) / 2;
    const z = c.kind === "circle" ? c.z : (c.minZ + c.maxZ) / 2;
    if (!isBuildable(x, z, halfW, halfD)) return false;
    for (const other of this.colliders) if (other !== against && colliderGap(other, c) < MIN_CORRIDOR_GAP) return false;
    this.colliders.push(c);
    return true;
  }

  /** Something to look at only. */
  decorate(prop: PropBlueprint): void {
    this.props.push(prop);
  }

  building(kind: "house" | "tower" | "slab" | "cottage" | "garage" | "kiosk", lx: number, lz: number, w: number, d: number, h: number, color: string, accent?: string): Box | null {
    const box = boxAt(this.x + lx, this.z + lz, w, d, "tall");
    if (!this.add(box)) return null;
    this.props.push({ kind, x: this.x + lx, z: this.z + lz, w, h, d, rotY: 0, color, accent, heightClass: "tall" });
    return box;
  }

  round(kind: "tree" | "pine" | "rock", lx: number, lz: number, r: number, h: number, color: string): boolean {
    const heightClass = kind === "rock" ? "low" : "tall";
    if (!this.add({ kind: "circle", x: this.x + lx, z: this.z + lz, r, heightClass })) return false;
    this.props.push({ kind, x: this.x + lx, z: this.z + lz, w: r * 2, h, d: r * 2, rotY: this.rng() * Math.PI * 2, color, heightClass });
    return true;
  }

  trees(kind: "tree" | "pine", count: number, spread = 12.5): void {
    for (let i = 0; i < count; i++) {
      for (let attempt = 0; attempt < 10; attempt++) {
        const h = kind === "tree" ? randRange(this.rng, 3, 4.2) : randRange(this.rng, 4.8, 6.8);
        const color = this.pick(kind === "tree" ? LEAF_PALETTE : PINE_PALETTE);
        if (this.round(kind, randRange(this.rng, -spread, spread), randRange(this.rng, -spread, spread), kind === "tree" ? 0.6 : 0.7, h, color)) break;
      }
    }
  }

  /** A car parked along the side of a building that looks at the street. */
  parkedCar(along: Box): void {
    const front = this.rng() < 0.5;
    const alongX = this.rng() < 0.5;
    const midX = (along.minX + along.maxX) / 2;
    const midZ = (along.minZ + along.maxZ) / 2;
    const slide = randRange(this.rng, -1.4, 1.4);
    const w = alongX ? 2.6 : 1.35;
    const d = alongX ? 1.35 : 2.6;
    const x = alongX ? midX + slide : midX > this.x ? along.maxX + 0.95 : along.minX - 0.95;
    const z = alongX ? (midZ > this.z ? along.maxZ + 0.95 : along.minZ - 0.95) : midZ + slide;
    if (!this.add(boxAt(x, z, w, d, "low"), along)) return;
    this.props.push({ kind: "car", x, z, w, h: 1.15, d, rotY: (alongX ? 0 : Math.PI / 2) + (front ? Math.PI : 0), color: this.pick(CAR_PALETTE), heightClass: "low" });
  }

  chest(count: number): void {
    for (let slot = 0; slot < count; slot++) {
      for (let attempt = 0; attempt < 24; attempt++) {
        const x = this.x + randRange(this.rng, -12, 12);
        const z = this.z + randRange(this.rng, -12, 12);
        if (!isReachable(x, z, 0.9, this.colliders) || HAS_ITS_OWN_KEY.some((p) => Math.hypot(p.x - x, p.z - z) < p.radius + 1.6)) continue;
        if (this.chests.some((c) => Math.hypot(c.x - x, c.z - z) < 5)) continue;
        this.chests.push({ id: `${this.cx}:${this.cz}:${this.chests.length}`, x, z, rotY: randRange(this.rng, 0, Math.PI * 2) });
        break;
      }
    }
  }

  done(biome: BiomeKind): ChunkBlueprint {
    return {
      key: chunkKey(this.cx, this.cz), cx: this.cx, cz: this.cz, biome,
      colliders: this.colliders, chests: this.chests, props: this.props, bearDens: this.bearDens,
    };
  }
}

/** Dry land inside the city, clear of walls. */
export function isReachable(x: number, z: number, radius: number, colliders: readonly Collider[]): boolean {
  if (edgeShare(x, z) > 0.97) return false;
  if (riverDistance(x, z) < RIVER_HALF + 1.5 && !onBridge(x, z)) return false;
  if (Math.hypot((x - LAKE.x) / (LAKE.rx + 1.5), (z - LAKE.z) / (LAKE.rz + 1.5)) < 1) return false;
  if (Math.abs(x - RAIL.x) < RAIL.half + 1.2) return false;
  const probe: Collider = { kind: "circle", x, z, r: radius, heightClass: "low" };
  return colliders.every((c) => colliderGap(c, probe) >= 1.2);
}

const cache = new Map<string, ChunkBlueprint>();
const CACHE_MAX = 1200;

/** The same seed always builds the same chunk, on the server and in every browser. */
export function generateChunk(worldSeed: number, cx: number, cz: number, playerCount = 1): ChunkBlueprint {
  const id = `${worldSeed}:${playerCount >= 2 ? Math.floor(playerCount / 2) : 0}:${cx},${cz}`;
  let chunk = cache.get(id);
  if (!chunk) {
    if (cache.size >= CACHE_MAX) cache.clear();
    chunk = buildChunk(worldSeed, cx, cz, playerCount);
    cache.set(id, chunk);
  }
  return chunk;
}

function buildChunk(worldSeed: number, cx: number, cz: number, playerCount: number): ChunkBlueprint {
  const b = new Block(cx, cz, createRng(hashChunk(worldSeed, cx, cz, 101)));
  const biome = biomeOfChunk(cx, cz);
  const extraCoopChests = playerCount >= 2 ? Math.floor(playerCount / 2) : 0;
  if (biome === "afara") return b.done(biome);
  if (biome === "plaza") {
    square(b, 24, "#f6ebd2");
    b.chests.push({ id: "0:0:0", x: 7.5, z: -6.5, rotY: -Math.PI * 0.25 });
    if (extraCoopChests > 0) b.chests.push({ id: "0:0:1", x: -7.5, z: 6.5, rotY: Math.PI * 0.75 });
    return b.done(biome);
  }
  if (biome === "teleporter") {
    pollingStation(b);
    b.chest(1 + extraCoopChests);
    return b.done(biome);
  }

  if (biome === "birouri") offices(b);
  else if (biome === "blocuri") estate(b);
  else if (biome === "vile") villas(b);
  else if (biome === "parc") park(b);
  else if (biome === "padure") forest(b);
  else oldTown(b);
  if (biome !== "padure") streetLamps(b);
  if (biome !== "parc" && biome !== "padure") roadworks(b);
  b.chest((b.rng() < 0.3 ? 1 : 0) + (extraCoopChests > 0 && b.rng() < 0.5 ? 1 : 0));
  return b.done(biome);
}

function square(b: Block, size: number, accent: string): void {
  b.decorate({ kind: "plazaTile", x: b.x, z: b.z, w: size, h: 0.14, d: size, rotY: 0, color: "#fffaf0", accent });
  for (const [sx, sz] of CORNERS) lamp(b, sx * (size / 2 - 0.5), sz * (size / 2 - 0.5));
}

const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

function pollingStation(b: Block): void {
  b.decorate({ kind: "plazaTile", x: b.x, z: b.z, w: 26, h: 0.18, d: 26, rotY: 0, color: "#fffaf0", accent: "#ffeec2" });
  b.colliders.push({ kind: "circle", x: b.x, z: b.z, r: 1.4, heightClass: "tall" });
  b.decorate({ kind: "teleporter", x: b.x, z: b.z, w: 2.8, h: 4.1, d: 2.8, rotY: 0, color: "#c9d1ee", accent: "#ffd23f", heightClass: "tall" });
  for (const [sx, sz] of CORNERS) {
    const x = b.x + sx * 12.2;
    const z = b.z + sz * 12.2;
    if (distToRoads(x, z) < ROAD_HALF || riverDistance(x, z) < RIVER_HALF + 2) continue;
    b.colliders.push({ kind: "circle", x, z, r: 0.7, heightClass: "tall" });
    b.decorate({ kind: "column", x, z, w: 1.2, h: 3.9, d: 1.2, rotY: 0, color: "#fff8ea", accent: "#ffd23f", heightClass: "tall" });
  }
}

function distToRoads(x: number, z: number): number {
  let best = Infinity;
  for (const road of ROADS) best = Math.min(best, distToLine(x, z, road.points));
  return best;
}

function lamp(b: Block, lx: number, lz: number): void {
  const x = b.x + lx;
  const z = b.z + lz;
  if (distToRoads(x, z) < ROAD_HALF || riverDistance(x, z) < RIVER_HALF + 1 || Math.abs(x - RAIL.x) < RAIL.half + 1) return;
  b.decorate({ kind: "streetlamp", x, z, w: 0.4, h: 3.8, d: 0.4, rotY: 0, color: "#8f9bd0" });
}

/** Lamps do not stop anyone, so they can stand right on the corners. */
function streetLamps(b: Block): void {
  const [sx, sz] = CORNERS[Math.floor(b.rng() * 4)]!;
  lamp(b, sx * 12.6, sz * 12.6);
  lamp(b, -sx * 12.6, -sz * 12.6);
}

/** Some streets are dug up. Which ones, only the seed knows; the real city works the same way. */
function roadworks(b: Block): void {
  if (b.rng() > 0.09) return;
  const alongX = b.rng() < 0.5;
  const x = b.x + (alongX ? 0 : 12.6);
  const z = b.z + (alongX ? 12.6 : 0);
  const w = alongX ? 6 : 1.6;
  const d = alongX ? 1.6 : 6;
  if (!isBuildable(x, z, w / 2, d / 2)) return;
  const box = boxAt(x, z, w, d, "low");
  if (b.colliders.some((c) => { const gap = colliderGap(c, box); return gap < MIN_CORRIDOR_GAP && gap > 0.6; })) return;
  b.colliders.push(box);
  b.decorate({ kind: "roadworks", x, z, w, h: 1.1, d, rotY: 0, color: "#ffb347", heightClass: "low" });
}

/** The old centre: up to four houses with their fronts on the street and a yard between them. */
function oldTown(b: Block): void {
  const front = b.rng();
  const lots: Box[] = [];
  const house = (sx: number, sz: number, w: number, d: number): void => {
    const h = randRange(b.rng, 6.5, 11);
    const made = b.building("house", sx * (BLOCK_HALF - w / 2), sz * (BLOCK_HALF - d / 2), w, d, h, b.pick(HOUSE_PALETTE));
    if (made) lots.push(made);
  };
  if (front < 0.3) {
    // One long front on a side, two houses across the yard
    const side = b.rng() < 0.5 ? 1 : -1;
    const alongX = b.rng() < 0.5;
    const depth = randRange(b.rng, 7, 8.6);
    house(alongX ? 0 : side, alongX ? side : 0, alongX ? BLOCK_HALF * 2 : depth, alongX ? depth : BLOCK_HALF * 2);
    for (const s of [-1, 1]) if (b.rng() < 0.75) house(alongX ? s : -side, alongX ? -side : s, randRange(b.rng, 7, 9), randRange(b.rng, 7, 9));
  } else {
    const empty = Math.floor(b.rng() * 5);
    CORNERS.forEach(([sx, sz], i) => {
      if (i !== empty) house(sx, sz, randRange(b.rng, 7, 9.2), randRange(b.rng, 7, 9.2));
    });
  }
  for (const lot of lots) if (b.rng() < 0.6) b.parkedCar(lot);
  if (lots.length < 4) b.trees("tree", 2, 9);
}

/** Pipera: glass towers, and cars everywhere. */
function offices(b: Block): void {
  const towers: Box[] = [];
  const tower = (lx: number, lz: number, w: number, d: number, h: number): void => {
    const made = b.building("tower", lx, lz, w, d, h, b.pick(TOWER_PALETTE));
    if (made) towers.push(made);
  };
  const plan = b.rng();
  if (plan < 0.45) {
    tower(randRange(b.rng, -3, 3), randRange(b.rng, -3, 3), randRange(b.rng, 12, 15), randRange(b.rng, 12, 15), randRange(b.rng, 17, 27));
  } else {
    const s = b.rng() < 0.5 ? 1 : -1;
    tower(-6.6, -6.6 * s, 9.5, 9.5, randRange(b.rng, 14, 24));
    tower(6.6, 6.6 * s, 9.5, 9.5, randRange(b.rng, 12, 20));
  }
  if (towers.length === 0) {
    const kiosk = b.building("kiosk", randRange(b.rng, -6, 6), randRange(b.rng, -6, 6), 4.4, 3.4, 3.2, "#fff6e2", "#ffd23f");
    if (kiosk) towers.push(kiosk);
  }
  for (const t of towers) for (let i = 0; i < 3; i++) b.parkedCar(t);
}

/** Berceni, Titan, Rahova: long slabs of flats with a strip of green between them. */
function estate(b: Block): void {
  const alongX = b.rng() < 0.5;
  const slabs: Box[] = [];
  for (const side of [-1, 1]) {
    if (b.rng() < 0.2) continue;
    const length = randRange(b.rng, 17, BLOCK_HALF * 2);
    const depth = 7.6;
    const off = side * (BLOCK_HALF - depth / 2);
    const slide = randRange(b.rng, -1, 1) * (BLOCK_HALF - length / 2);
    const made = b.building("slab", alongX ? slide : off, alongX ? off : slide, alongX ? length : depth, alongX ? depth : length, randRange(b.rng, 10, 15), b.pick(SLAB_PALETTE));
    if (made) slabs.push(made);
  }
  for (const s of slabs) for (let i = 0; i < 2; i++) if (b.rng() < 0.7) b.parkedCar(s);
  if (slabs.length < 2) {
    for (let i = 0; i < 2; i++) b.building("garage", randRange(b.rng, -8, 8), randRange(b.rng, -8, 8), 6.4, 3, 2.5, "#dfe3ee", "#b9c4ec");
  }
  b.trees("tree", 3, 9);
}

/** Houses with gardens. */
function villas(b: Block): void {
  const houses: Box[] = [];
  const empty = Math.floor(b.rng() * 3);
  CORNERS.forEach(([sx, sz], i) => {
    if (i === empty || b.rng() < 0.2) return;
    const w = randRange(b.rng, 5, 6.6);
    const d = randRange(b.rng, 4.8, 6);
    const made = b.building("cottage", sx * (BLOCK_HALF - 0.6 - w / 2), sz * (BLOCK_HALF - 0.6 - d / 2), w, d, randRange(b.rng, 3.6, 4.6), "#fffaf0", "#f2a48e");
    if (made) houses.push(made);
  });
  for (const h of houses) if (b.rng() < 0.4) b.parkedCar(h);
  b.trees("tree", 4, 11);
  for (let i = 0; i < 2; i++) {
    const alongX = b.rng() < 0.5;
    const x = b.x + randRange(b.rng, -8, 8);
    const z = b.z + randRange(b.rng, -8, 8);
    const w = alongX ? 3.6 : 0.4;
    const d = alongX ? 0.4 : 3.6;
    if (b.add(boxAt(x, z, w, d, "low"))) b.decorate({ kind: "fence", x, z, w, h: 1, d, rotY: 0, color: "#d3b290", heightClass: "low" });
  }
}

function park(b: Block): void {
  b.trees("tree", 7, 13);
  for (let i = 0; i < 3; i++) {
    const x = b.x + randRange(b.rng, -13, 13);
    const z = b.z + randRange(b.rng, -13, 13);
    if (isReachable(x, z, 1.2, b.colliders) && isBuildable(x, z, 1, 1)) {
      b.decorate({ kind: "bench", x, z, w: 1.8, h: 0.5, d: 0.6, rotY: Math.floor(b.rng() * 4) * (Math.PI / 2), color: "#d3b290" });
    }
  }
}

/** Pădurea Băneasa, next to the zoo: pines, and bears that live off the bins at its edge. */
function forest(b: Block): void {
  if (b.rng() < 0.4) {
    const lx = randRange(b.rng, -8, 8);
    const lz = randRange(b.rng, -8, 8);
    const x = b.x + lx;
    const z = b.z + lz;
    if (b.add(boxAt(x, z, 2.8, 1.6, "low"))) {
      b.decorate({ kind: "dumpster", x, z, w: 2.8, h: 1.35, d: 1.6, rotY: 0, color: "#9cc4ae", accent: "#b4bfd8", heightClass: "low" });
      b.bearDens.push({ id: `${b.cx}:${b.cz}:bear:0`, x, z: z + (lz > 0 ? -2.6 : 2.6), homeX: x, homeZ: z });
    }
  }
  const den = b.bearDens[0];
  for (let i = 0; i < 9; i++) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const lx = randRange(b.rng, -13, 13);
      const lz = randRange(b.rng, -13, 13);
      if (den && Math.hypot(b.x + lx - den.x, b.z + lz - den.z) < 3) continue;
      if (i < 7 ? b.round("pine", lx, lz, 0.7, randRange(b.rng, 4.8, 6.8), b.pick(PINE_PALETTE)) : b.round("rock", lx, lz, randRange(b.rng, 0.75, 1.15), randRange(b.rng, 0.9, 1.5), "#d5dbea")) break;
    }
  }
}

/** The nearest dry, open spot to (x, z): used to put things down where anyone can reach them. */
export function openSpotNear(worldSeed: number, x: number, z: number, radius = 1): { x: number; z: number } {
  for (let ring = 0; ring <= 48; ring++) {
    for (let k = 0; k < Math.max(1, ring * 6); k++) {
      const a = (k * Math.PI * 2) / Math.max(1, ring * 6);
      const px = x + Math.cos(a) * ring;
      const pz = z + Math.sin(a) * ring;
      const { cx, cz } = worldToChunk(px, pz);
      if (isReachable(px, pz, radius, generateChunk(worldSeed, cx, cz).colliders)) return { x: px, z: pz };
    }
  }
  return { x, z };
}
