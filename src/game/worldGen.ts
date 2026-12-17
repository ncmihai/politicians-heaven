import { createRng, hashChunk, randRange } from "./prng";
import type { BearDenBlueprint, BiomeKind, ChestBlueprint, ChunkBlueprint, Collider, PropBlueprint } from "./types";

export const CHUNK_SIZE = 32;
export const HALF_CHUNK = CHUNK_SIZE / 2;
export const MIN_CORRIDOR_GAP = 4.2;
const BORDER_MARGIN = MIN_CORRIDOR_GAP / 2;

export type RawBiomeKind = "city" | "countryside" | "mountain";

const TELEPORTER_CANDIDATES: readonly { cx: number; cz: number }[] = (() => {
  const list: { cx: number; cz: number }[] = [];
  for (let cx = -5; cx <= 5; cx++) {
    for (let cz = -5; cz <= 5; cz++) {
      const d = Math.hypot(cx, cz);
      if (d >= 3.2 && d <= 4.4) list.push({ cx, cz });
    }
  }
  return list;
})();

const BUILDING_PALETTE = ["#d79c6d", "#c88a72", "#cfc2ae", "#b9846e", "#d6b180"];
const CAR_PALETTE = ["#e04b43", "#3d85c6", "#f2c14e", "#4ca973", "#e8833a", "#d9d2c5"];
const PINE_PALETTE = ["#244a38", "#2f5d47", "#1e3f30"];

const teleporterCache = new Map<number, { cx: number; cz: number }>();

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function worldToChunk(x: number, z: number): { cx: number; cz: number } {
  return {
    cx: Math.floor((x + HALF_CHUNK) / CHUNK_SIZE),
    cz: Math.floor((z + HALF_CHUNK) / CHUNK_SIZE),
  };
}

function hash01(seed: number, ix: number, iz: number, salt: number): number {
  return (hashChunk(seed, ix, iz, salt) >>> 0) / 0x100000000;
}

/** Smooth deterministic 2D value noise (Hermite bilinear interpolation) in [0, 1]. */
function macroNoise2D(worldSeed: number, x: number, z: number, salt: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const n00 = hash01(worldSeed, ix, iz, salt);
  const n10 = hash01(worldSeed, ix + 1, iz, salt);
  const n01 = hash01(worldSeed, ix, iz + 1, salt);
  const n11 = hash01(worldSeed, ix + 1, iz + 1, salt);
  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

/** Deterministic macro-biome sampler producing coherent 3–5 chunk Romanian regions. */
export function sampleRawBiome(worldSeed: number, cx: number, cz: number): RawBiomeKind {
  const dist = Math.hypot(cx, cz);
  if (dist <= 1.6) return "city";

  const freq = 0.26;
  const elevation = macroNoise2D(worldSeed, cx * freq, cz * freq, 4103);
  const urbanity = macroNoise2D(worldSeed, cx * freq + 17.3, cz * freq - 9.7, 7919);

  // Keep the initial 5x5 spawn window (max corner dist ~2.83) free of mountain bears;
  // mountains start cleanly right outside the initial ring (dist > 2.9).
  if (dist > 2.9 && elevation >= 0.55) return "mountain";

  const cityThreshold = dist <= 2.6 ? 0.42 : 0.50;
  return urbanity >= cityThreshold ? "city" : "countryside";
}

export function getTeleporterChunkCoord(worldSeed: number): { cx: number; cz: number } {
  const cached = teleporterCache.get(worldSeed);
  if (cached) return cached;

  const preferred = TELEPORTER_CANDIDATES.filter((c) => sampleRawBiome(worldSeed, c.cx, c.cz) !== "city");
  const pool = preferred.length > 0 ? preferred : TELEPORTER_CANDIDATES;
  const rng = createRng(hashChunk(worldSeed, 0, 0, 9001));
  const picked = pool[Math.floor(rng() * pool.length)]!;

  if (teleporterCache.size >= 32) {
    const oldest = teleporterCache.keys().next().value;
    if (oldest !== undefined) teleporterCache.delete(oldest);
  }
  teleporterCache.set(worldSeed, picked);
  return picked;
}

export function getTeleporterWorldPos(worldSeed: number): { x: number; z: number } {
  const { cx, cz } = getTeleporterChunkCoord(worldSeed);
  return { x: cx * CHUNK_SIZE, z: cz * CHUNK_SIZE };
}

export function sampleBiomeAtChunk(worldSeed: number, cx: number, cz: number): BiomeKind {
  if (cx === 0 && cz === 0) return "plaza";
  const tp = getTeleporterChunkCoord(worldSeed);
  if (cx === tp.cx && cz === tp.cz) return "teleporter";
  return sampleRawBiome(worldSeed, cx, cz);
}

export function sampleBiomeAtWorld(worldSeed: number, x: number, z: number): BiomeKind {
  const { cx, cz } = worldToChunk(x, z);
  return sampleBiomeAtChunk(worldSeed, cx, cz);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function colliderGap(a: Collider, b: Collider): number {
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

function withinChunkBorder(c: Collider, centerX: number, centerZ: number): boolean {
  const minX = centerX - HALF_CHUNK + BORDER_MARGIN;
  const maxX = centerX + HALF_CHUNK - BORDER_MARGIN;
  const minZ = centerZ - HALF_CHUNK + BORDER_MARGIN;
  const maxZ = centerZ + HALF_CHUNK - BORDER_MARGIN;
  if (c.kind === "circle") {
    return c.x - c.r >= minX && c.x + c.r <= maxX && c.z - c.r >= minZ && c.z + c.r <= maxZ;
  }
  return c.minX >= minX && c.maxX <= maxX && c.minZ >= minZ && c.maxZ <= maxZ;
}

function tryAddCollider(
  colliders: Collider[],
  candidate: Collider,
  centerX: number,
  centerZ: number,
  reservedSpot?: { x: number; z: number; r: number },
): boolean {
  if (!withinChunkBorder(candidate, centerX, centerZ)) return false;
  if (reservedSpot) {
    const gap = colliderGap(candidate, {
      kind: "circle",
      x: reservedSpot.x,
      z: reservedSpot.z,
      r: reservedSpot.r,
      heightClass: "low",
    });
    if (gap < 0.8) return false;
  }
  for (let i = 0; i < colliders.length; i++) {
    if (colliderGap(colliders[i]!, candidate) < MIN_CORRIDOR_GAP) return false;
  }
  colliders.push(candidate);
  return true;
}

function isClearOfColliders(x: number, z: number, radius: number, minGap: number, colliders: readonly Collider[]): boolean {
  const probe: Collider = { kind: "circle", x, z, r: radius, heightClass: "low" };
  for (let i = 0; i < colliders.length; i++) {
    if (colliderGap(colliders[i]!, probe) < minGap) return false;
  }
  return true;
}

function isClearForChest(x: number, z: number, colliders: readonly Collider[], existing: readonly ChestBlueprint[]): boolean {
  if (!isClearOfColliders(x, z, 0.9, 1.2, colliders)) return false;
  for (let i = 0; i < existing.length; i++) {
    if (Math.hypot(existing[i]!.x - x, existing[i]!.z - z) < 5.0) return false;
  }
  return true;
}

function overlapsRoadStrip(
  lx: number,
  lz: number,
  halfW: number,
  halfD: number,
  hasHoriz: boolean,
  hasVert: boolean,
  roadHalfWidth: number,
): boolean {
  if (hasHoriz && Math.abs(lz) - halfD < roadHalfWidth) return true;
  if (hasVert && Math.abs(lx) - halfW < roadHalfWidth) return true;
  return false;
}

function tryPlaceChests(
  rng: () => number,
  cx: number,
  cz: number,
  centerX: number,
  centerZ: number,
  count: number,
  colliders: readonly Collider[],
  chests: ChestBlueprint[],
): void {
  for (let slot = 0; slot < count; slot++) {
    for (let attempt = 0; attempt < 18; attempt++) {
      const lx = randRange(rng, -11.5, 11.5);
      const lz = randRange(rng, -11.5, 11.5);
      const wx = centerX + lx;
      const wz = centerZ + lz;
      if (!isClearForChest(wx, wz, colliders, chests)) continue;
      chests.push({
        id: `${cx}:${cz}:${chests.length}`,
        x: wx,
        z: wz,
        rotY: randRange(rng, 0, Math.PI * 2),
      });
      break;
    }
  }
}

export function generateChunk(worldSeed: number, cx: number, cz: number, playerCount = 1): ChunkBlueprint {
  const key = chunkKey(cx, cz);
  const centerX = cx * CHUNK_SIZE;
  const centerZ = cz * CHUNK_SIZE;
  const colliders: Collider[] = [];
  const chests: ChestBlueprint[] = [];
  const props: PropBlueprint[] = [];
  const bearDens: BearDenBlueprint[] = [];

  const tp = getTeleporterChunkCoord(worldSeed);
  const rng = createRng(hashChunk(worldSeed, cx, cz, 101));
  const extraCoopChests = playerCount >= 2 ? Math.floor(playerCount / 2) : 0;

  if (cx === 0 && cz === 0) {
    props.push({
      kind: "plazaTile",
      x: centerX,
      z: centerZ,
      w: 24,
      h: 0.14,
      d: 24,
      rotY: 0,
      color: "#d9c2a3",
      accent: "#b59673",
    });
    const corners: [number, number][] = [
      [-11.5, -11.5],
      [11.5, -11.5],
      [-11.5, 11.5],
      [11.5, 11.5],
    ];
    for (const [lx, lz] of corners) {
      const wx = centerX + lx;
      const wz = centerZ + lz;
      if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.45, heightClass: "tall" }, centerX, centerZ)) {
        props.push({
          kind: "streetlamp",
          x: wx,
          z: wz,
          w: 0.4,
          h: 3.8,
          d: 0.4,
          rotY: 0,
          color: "#3b3248",
          accent: "#ffe296",
          heightClass: "tall",
        });
      }
    }
    chests.push({ id: "0:0:0", x: centerX + 7.5, z: centerZ - 6.5, rotY: -Math.PI * 0.25 });
    if (extraCoopChests > 0) {
      chests.push({ id: "0:0:1", x: centerX - 7.5, z: centerZ + 6.5, rotY: Math.PI * 0.75 });
    }
    return { key, cx, cz, biome: "plaza", colliders, chests, props, bearDens };
  }

  if (cx === tp.cx && cz === tp.cz) {
    props.push({
      kind: "plazaTile",
      x: centerX,
      z: centerZ,
      w: 26,
      h: 0.18,
      d: 26,
      rotY: 0,
      color: "#d8bd97",
      accent: "#f4b961",
    });
    tryAddCollider(colliders, { kind: "circle", x: centerX, z: centerZ, r: 1.4, heightClass: "tall" }, centerX, centerZ);
    props.push({
      kind: "teleporter",
      x: centerX,
      z: centerZ,
      w: 2.8,
      h: 4.1,
      d: 2.8,
      rotY: 0,
      color: "#43335a",
      accent: "#ffd966",
      heightClass: "tall",
    });

    const outerCorners: [number, number][] = [
      [-12.2, -12.2],
      [12.2, -12.2],
      [-12.2, 12.2],
      [12.2, 12.2],
    ];
    for (const [lx, lz] of outerCorners) {
      const wx = centerX + lx;
      const wz = centerZ + lz;
      if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.7, heightClass: "tall" }, centerX, centerZ)) {
        props.push({
          kind: "column",
          x: wx,
          z: wz,
          w: 1.2,
          h: 3.9,
          d: 1.2,
          rotY: 0,
          color: "#e6d2b5",
          accent: "#ff9b42",
          heightClass: "tall",
        });
      }
    }
    tryPlaceChests(rng, cx, cz, centerX, centerZ, 1 + extraCoopChests, colliders, chests);
    return { key, cx, cz, biome: "teleporter", colliders, chests, props, bearDens };
  }

  const biome = sampleRawBiome(worldSeed, cx, cz);

  if (biome === "city") {
    // Connected Bucharest boulevard grid (even cz -> horizontal, even cx -> vertical; fallback minor street)
    let hasHoriz = Math.abs(cz) % 2 === 0;
    let hasVert = Math.abs(cx) % 2 === 0;
    if (!hasHoriz && !hasVert) {
      if (((cx + cz) & 1) === 0) hasHoriz = true;
      else hasVert = true;
    }

    if (hasHoriz) {
      props.push({
        kind: "road",
        x: centerX,
        z: centerZ,
        w: CHUNK_SIZE,
        h: 0.08,
        d: 8.4,
        rotY: 0,
        color: "#4b4453",
        accent: "#f3c777",
      });
      props.push({
        kind: "crosswalk",
        x: centerX + (hasVert ? 6.4 : 0),
        z: centerZ,
        w: 2.6,
        h: 0.095,
        d: 7.2,
        rotY: 0,
        color: "#f2e5d0",
      });
    }
    if (hasVert) {
      props.push({
        kind: "road",
        x: centerX,
        z: centerZ,
        w: 8.4,
        h: 0.088, // slight vertical offset avoids Z-fighting at boulevard intersections
        d: CHUNK_SIZE,
        rotY: 0,
        color: "#4b4453",
        accent: "#f3c777",
      });
      props.push({
        kind: "crosswalk",
        x: centerX,
        z: centerZ + (hasHoriz ? 6.4 : 0),
        w: 7.2,
        h: 0.1,
        d: 2.6,
        rotY: 0,
        color: "#f2e5d0",
      });
    }

    // 2–3 taller Bucharest apartment blocks off all road strips
    const bCount = 2 + (rng() < 0.6 ? 1 : 0);
    for (let i = 0; i < bCount; i++) {
      for (let attempt = 0; attempt < 24; attempt++) {
        const bw = randRange(rng, 4.8, 6.4);
        const bd = randRange(rng, 4.6, 5.8);
        const bh = randRange(rng, 4.8, 7.6);
        const sx = rng() < 0.5 ? -1 : 1;
        const sz = rng() < 0.5 ? -1 : 1;
        const lx = hasVert ? sx * randRange(rng, 7.6, 10.6) : randRange(rng, -10.5, 10.5);
        const lz = hasHoriz ? sz * randRange(rng, 7.6, 10.6) : randRange(rng, -10.5, 10.5);
        if (overlapsRoadStrip(lx, lz, bw / 2, bd / 2, hasHoriz, hasVert, 4.4)) continue;

        const wx = centerX + lx;
        const wz = centerZ + lz;
        const col: Collider = {
          kind: "aabb",
          minX: wx - bw / 2,
          maxX: wx + bw / 2,
          minZ: wz - bd / 2,
          maxZ: wz + bd / 2,
          heightClass: "tall",
        };
        if (tryAddCollider(colliders, col, centerX, centerZ)) {
          const color = BUILDING_PALETTE[Math.floor(rng() * BUILDING_PALETTE.length)]!;
          props.push({
            kind: "building",
            x: wx,
            z: wz,
            w: bw,
            h: bh,
            d: bd,
            rotY: 0,
            color,
            accent: "#ffe08a",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    // 2–4 parked low-poly cars along road shoulders
    const carCount = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < carCount; i++) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const alongHoriz = hasHoriz && (!hasVert || rng() < 0.5);
        const side = rng() < 0.5 ? -1 : 1;
        const along = randRange(rng, -11.5, 11.5);
        if (hasHoriz && hasVert && Math.abs(along) < 5.8) continue;
        const across = side * randRange(rng, 2.3, 3.3);
        const wx = centerX + (alongHoriz ? along : across);
        const wz = centerZ + (alongHoriz ? across : along);
        const cw = alongHoriz ? 2.6 : 1.35;
        const cd = alongHoriz ? 1.35 : 2.6;
        const col: Collider = {
          kind: "aabb",
          minX: wx - cw / 2,
          maxX: wx + cw / 2,
          minZ: wz - cd / 2,
          maxZ: wz + cd / 2,
          heightClass: "low",
        };
        if (tryAddCollider(colliders, col, centerX, centerZ)) {
          const color = CAR_PALETTE[Math.floor(rng() * CAR_PALETTE.length)]!;
          props.push({
            kind: "car",
            x: wx,
            z: wz,
            w: cw,
            h: 1.15,
            d: cd,
            rotY: alongHoriz ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2,
            color,
            accent: "#fff1b8",
            heightClass: "low",
          });
          break;
        }
      }
    }

    // 2 streetlamps
    for (let i = 0; i < 2; i++) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const alongHoriz = hasHoriz && (!hasVert || i === 0);
        const side = i === 0 ? -1 : 1;
        const along = randRange(rng, -11, 11);
        if (hasHoriz && hasVert && Math.abs(along) < 5.4) continue;
        const across = side * 4.8;
        const wx = centerX + (alongHoriz ? along : across);
        const wz = centerZ + (alongHoriz ? across : along);
        if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.4, heightClass: "tall" }, centerX, centerZ)) {
          props.push({
            kind: "streetlamp",
            x: wx,
            z: wz,
            w: 0.4,
            h: 3.7,
            d: 0.4,
            rotY: 0,
            color: "#3b3248",
            accent: "#ffe296",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    const chestCount = (rng() < 0.45 ? 1 : 0) + (extraCoopChests > 0 && rng() < 0.5 ? 1 : 0);
    tryPlaceChests(rng, cx, cz, centerX, centerZ, chestCount, colliders, chests);
  } else if (biome === "countryside") {
    // La Țară: sunlit dirt lane, cottages, haystacks, wooden fences, orchard trees & ambient grazing sheep/cows
    const hasHoriz = Math.abs(cz) % 2 === 0;
    const hasVert = Math.abs(cx) % 2 === 0;
    if (hasHoriz) {
      props.push({
        kind: "dirtRoad",
        x: centerX,
        z: centerZ,
        w: CHUNK_SIZE,
        h: 0.06,
        d: 6.2,
        rotY: 0,
        color: "#b78f5d",
      });
    }
    if (hasVert) {
      props.push({
        kind: "dirtRoad",
        x: centerX,
        z: centerZ,
        w: 6.2,
        h: 0.066,
        d: CHUNK_SIZE,
        rotY: 0,
        color: "#b78f5d",
      });
    }

    // 1–2 Romanian village cottages
    const cottageCount = 1 + (rng() < 0.45 ? 1 : 0);
    for (let i = 0; i < cottageCount; i++) {
      for (let attempt = 0; attempt < 18; attempt++) {
        const cw = randRange(rng, 4.6, 5.6);
        const cd = randRange(rng, 4.0, 4.8);
        const ch = randRange(rng, 3.1, 3.6);
        const lx = randRange(rng, -10.5, 10.5);
        const lz = randRange(rng, -10.5, 10.5);
        if (overlapsRoadStrip(lx, lz, cw / 2, cd / 2, hasHoriz, hasVert, 3.4)) continue;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        const col: Collider = {
          kind: "aabb",
          minX: wx - cw / 2,
          maxX: wx + cw / 2,
          minZ: wz - cd / 2,
          maxZ: wz + cd / 2,
          heightClass: "tall",
        };
        if (tryAddCollider(colliders, col, centerX, centerZ)) {
          props.push({
            kind: "cottage",
            x: wx,
            z: wz,
            w: cw,
            h: ch,
            d: cd,
            rotY: Math.floor(rng() * 4) * (Math.PI / 2),
            color: "#f0e8d5",
            accent: "#b84a36",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    // 3–5 golden haystacks (căpițe de fân)
    const haystackCount = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < haystackCount; i++) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const lx = randRange(rng, -11.8, 11.8);
        const lz = randRange(rng, -11.8, 11.8);
        if (overlapsRoadStrip(lx, lz, 1.4, 1.4, hasHoriz, hasVert, 3.3)) continue;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 1.35, heightClass: "low" }, centerX, centerZ)) {
          props.push({
            kind: "haystack",
            x: wx,
            z: wz,
            w: 2.7,
            h: randRange(rng, 2.0, 2.45),
            d: 2.7,
            rotY: randRange(rng, 0, Math.PI * 2),
            color: "#dfaf4b",
            accent: "#b6842d",
            heightClass: "low",
          });
          break;
        }
      }
    }

    // 2–3 rustic wooden fence segments
    const fenceCount = 2 + (rng() < 0.5 ? 1 : 0);
    for (let i = 0; i < fenceCount; i++) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const horizFence = rng() < 0.5;
        const fw = horizFence ? 3.2 : 0.45;
        const fd = horizFence ? 0.45 : 3.2;
        const lx = randRange(rng, -11.5, 11.5);
        const lz = randRange(rng, -11.5, 11.5);
        if (overlapsRoadStrip(lx, lz, fw / 2, fd / 2, hasHoriz, hasVert, 3.3)) continue;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        const col: Collider = {
          kind: "aabb",
          minX: wx - fw / 2,
          maxX: wx + fw / 2,
          minZ: wz - fd / 2,
          maxZ: wz + fd / 2,
          heightClass: "low",
        };
        if (tryAddCollider(colliders, col, centerX, centerZ)) {
          props.push({
            kind: "fence",
            x: wx,
            z: wz,
            w: fw,
            h: 1.0,
            d: fd,
            rotY: 0,
            color: "#7d5333",
            heightClass: "low",
          });
          break;
        }
      }
    }

    // 2–3 orchard trees
    const treeCount = 2 + (rng() < 0.5 ? 1 : 0);
    for (let i = 0; i < treeCount; i++) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const lx = randRange(rng, -12, 12);
        const lz = randRange(rng, -12, 12);
        if (overlapsRoadStrip(lx, lz, 0.7, 0.7, hasHoriz, hasVert, 3.4)) continue;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        if (tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r: 0.65, heightClass: "tall" }, centerX, centerZ)) {
          props.push({
            kind: "tree",
            x: wx,
            z: wz,
            w: 2.2,
            h: randRange(rng, 3.0, 3.9),
            d: 2.2,
            rotY: randRange(rng, 0, Math.PI * 2),
            color: rng() < 0.55 ? "#7a9e48" : "#c78b3b",
            accent: "#6b4730",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    // 3–5 ambient grazing sheep & cows (non-blocking visual props clear of colliders)
    const animalCount = 3 + Math.floor(rng() * 3);
    for (let i = 0; i < animalCount; i++) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const lx = randRange(rng, -12.2, 12.2);
        const lz = randRange(rng, -12.2, 12.2);
        if (overlapsRoadStrip(lx, lz, 0.8, 0.8, hasHoriz, hasVert, 3.4)) continue;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        if (!isClearOfColliders(wx, wz, 0.55, 1.4, colliders)) continue;
        const isCow = rng() < 0.35;
        props.push({
          kind: isCow ? "cow" : "sheep",
          x: wx,
          z: wz,
          w: isCow ? 1.4 : 0.9,
          h: isCow ? 1.25 : 0.85,
          d: isCow ? 0.8 : 0.6,
          rotY: randRange(rng, 0, Math.PI * 2),
          color: isCow ? "#f5f1e6" : "#f4eedf",
          accent: isCow ? "#5c3d28" : "#2f2c33",
        });
        break;
      }
    }

    const chestCount = (rng() < 0.5 ? 1 : 0) + (extraCoopChests > 0 && rng() < 0.5 ? 1 : 0);
    tryPlaceChests(rng, cx, cz, centerX, centerZ, chestCount, colliders, chests);
  } else {
    // Munte / Stațiune: optional resort road, dumpster + Carpathian bear den FIRST, then pines, cabins, boulders
    const hasHoriz = Math.abs(cz) % 2 === 0;
    const hasVert = Math.abs(cx) % 2 === 0;
    if (hasHoriz) {
      props.push({
        kind: "road",
        x: centerX,
        z: centerZ,
        w: CHUNK_SIZE,
        h: 0.06,
        d: 6.8,
        rotY: 0,
        color: "#585c66",
      });
    }
    if (hasVert) {
      props.push({
        kind: "road",
        x: centerX,
        z: centerZ,
        w: 6.8,
        h: 0.066,
        d: CHUNK_SIZE,
        rotY: 0,
        color: "#585c66",
      });
    }

    // Bias dumpster toward any bordering Bucharest city edge so bears forage at resort outskirts
    let edgeBiasX = 0;
    let edgeBiasZ = 0;
    if (sampleRawBiome(worldSeed, cx + 1, cz) === "city") edgeBiasX = 1;
    else if (sampleRawBiome(worldSeed, cx - 1, cz) === "city") edgeBiasX = -1;
    if (sampleRawBiome(worldSeed, cx, cz + 1) === "city") edgeBiasZ = 1;
    else if (sampleRawBiome(worldSeed, cx, cz - 1) === "city") edgeBiasZ = -1;

    // Place dumpster FIRST so every mountain chunk reliably gets 1 dumpster + 1 bearDen
    let reservedBearSpot: { x: number; z: number; r: number } | undefined;
    const dumpsterCandidates: [number, number, number][] = [];
    if (edgeBiasX !== 0 || edgeBiasZ !== 0) {
      const lx = edgeBiasX !== 0 ? edgeBiasX * 9.6 : randRange(rng, -7.5, 7.5);
      const lz = edgeBiasZ !== 0 ? edgeBiasZ * 9.6 : randRange(rng, -7.5, 7.5);
      dumpsterCandidates.push([lx, lz, edgeBiasX !== 0 ? Math.PI / 2 : 0]);
    }
    dumpsterCandidates.push(
      [randRange(rng, 5.8, 9.6) * (rng() < 0.5 ? -1 : 1), randRange(rng, 5.8, 9.6) * (rng() < 0.5 ? -1 : 1), 0],
      [7.8, 7.8, 0],
      [-7.8, -7.8, 0],
    );

    for (const [rawLx, rawLz, rotY] of dumpsterCandidates) {
      const lx = clamp(rawLx, -10.5, 10.5);
      const lz = clamp(rawLz, -10.5, 10.5);
      const rotated = Math.abs(Math.abs(rotY) - Math.PI / 2) < 0.05;
      const colW = rotated ? 1.6 : 2.8;
      const colD = rotated ? 2.8 : 1.6;
      const wx = centerX + lx;
      const wz = centerZ + lz;
      const col: Collider = {
        kind: "aabb",
        minX: wx - colW / 2,
        maxX: wx + colW / 2,
        minZ: wz - colD / 2,
        maxZ: wz + colD / 2,
        heightClass: "low",
      };
      if (tryAddCollider(colliders, col, centerX, centerZ)) {
        props.push({
          kind: "dumpster",
          x: wx,
          z: wz,
          w: 2.8,
          h: 1.35,
          d: 1.6,
          rotY,
          color: "#2f6b48",
          accent: "#4b5563",
          heightClass: "low",
        });

        // Bear foraging spot offset 2.6u toward chunk center so it stays strictly inside BORDER_MARGIN and clear of the dumpster
        const inwardX = centerX - wx;
        const inwardZ = centerZ - wz;
        const inLen = Math.hypot(inwardX, inwardZ) || 1;
        const offDirs: [number, number][] = [
          [inwardX / inLen, inwardZ / inLen],
          [0, lz >= 0 ? -1 : 1],
          [lx >= 0 ? -1 : 1, 0],
        ];
        const minX = centerX - HALF_CHUNK + BORDER_MARGIN;
        const maxX = centerX + HALF_CHUNK - BORDER_MARGIN;
        const minZ = centerZ - HALF_CHUNK + BORDER_MARGIN;
        const maxZ = centerZ + HALF_CHUNK - BORDER_MARGIN;
        for (const [dx, dz] of offDirs) {
          const bx = clamp(wx + dx * 2.6, minX, maxX);
          const bz = clamp(wz + dz * 2.6, minZ, maxZ);
          if (isClearOfColliders(bx, bz, 0.95, 0.25, colliders)) {
            bearDens.push({ id: `${cx}:${cz}:bear:0`, x: bx, z: bz, homeX: wx, homeZ: wz });
            reservedBearSpot = { x: bx, z: bz, r: 0.95 };
            break;
          }
        }
        break;
      }
    }

    // 1–2 alpine chalets (cabane / pensiuni)
    const cabinCount = 1 + (rng() < 0.45 ? 1 : 0);
    for (let i = 0; i < cabinCount; i++) {
      for (let attempt = 0; attempt < 18; attempt++) {
        const cw = randRange(rng, 4.8, 5.8);
        const cd = randRange(rng, 4.4, 5.2);
        const ch = randRange(rng, 3.8, 4.8);
        const lx = randRange(rng, -10.5, 10.5);
        const lz = randRange(rng, -10.5, 10.5);
        if (overlapsRoadStrip(lx, lz, cw / 2, cd / 2, hasHoriz, hasVert, 3.6)) continue;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        const col: Collider = {
          kind: "aabb",
          minX: wx - cw / 2,
          maxX: wx + cw / 2,
          minZ: wz - cd / 2,
          maxZ: wz + cd / 2,
          heightClass: "tall",
        };
        if (tryAddCollider(colliders, col, centerX, centerZ, reservedBearSpot)) {
          props.push({
            kind: "cabin",
            x: wx,
            z: wz,
            w: cw,
            h: ch,
            d: cd,
            rotY: Math.floor(rng() * 4) * (Math.PI / 2),
            color: "#7e4f32",
            accent: "#3e3a48",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    // 4–6 evergreen pines (brazi)
    const pineCount = 4 + Math.floor(rng() * 3);
    for (let i = 0; i < pineCount; i++) {
      for (let attempt = 0; attempt < 16; attempt++) {
        const lx = randRange(rng, -12.2, 12.2);
        const lz = randRange(rng, -12.2, 12.2);
        if (overlapsRoadStrip(lx, lz, 0.8, 0.8, hasHoriz, hasVert, 3.6)) continue;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        if (
          tryAddCollider(
            colliders,
            { kind: "circle", x: wx, z: wz, r: 0.72, heightClass: "tall" },
            centerX,
            centerZ,
            reservedBearSpot,
          )
        ) {
          props.push({
            kind: "pine",
            x: wx,
            z: wz,
            w: 2.6,
            h: randRange(rng, 4.8, 6.6),
            d: 2.6,
            rotY: randRange(rng, 0, Math.PI * 2),
            color: PINE_PALETTE[Math.floor(rng() * PINE_PALETTE.length)]!,
            accent: "#593b28",
            heightClass: "tall",
          });
          break;
        }
      }
    }

    // 2–3 granite boulders
    const rockCount = 2 + (rng() < 0.5 ? 1 : 0);
    for (let i = 0; i < rockCount; i++) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const lx = randRange(rng, -11.8, 11.8);
        const lz = randRange(rng, -11.8, 11.8);
        if (overlapsRoadStrip(lx, lz, 1.1, 1.1, hasHoriz, hasVert, 3.6)) continue;
        const wx = centerX + lx;
        const wz = centerZ + lz;
        const r = randRange(rng, 0.75, 1.15);
        if (
          tryAddCollider(colliders, { kind: "circle", x: wx, z: wz, r, heightClass: "low" }, centerX, centerZ, reservedBearSpot)
        ) {
          props.push({
            kind: "rock",
            x: wx,
            z: wz,
            w: r * 2,
            h: randRange(rng, 0.9, 1.5),
            d: r * 2,
            rotY: randRange(rng, 0, Math.PI * 2),
            color: "#7b848e",
            heightClass: "low",
          });
          break;
        }
      }
    }

    const chestCount = (rng() < 0.55 ? 1 : 0) + (extraCoopChests > 0 && rng() < 0.5 ? 1 : 0);
    tryPlaceChests(rng, cx, cz, centerX, centerZ, chestCount, colliders, chests);
  }

  return { key, cx, cz, biome, colliders, chests, props, bearDens };
}
