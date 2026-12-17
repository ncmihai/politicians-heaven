import { describe, expect, it } from "vitest";
import { normalizeSeed } from "./prng";
import type { Collider } from "./types";
import {
  CHUNK_SIZE,
  MIN_CORRIDOR_GAP,
  generateChunk,
  getTeleporterChunkCoord,
  getTeleporterWorldPos,
  sampleBiomeAtChunk,
  sampleBiomeAtWorld,
  sampleRawBiome,
  worldToChunk,
} from "./worldGen";

function colliderGap(a: Collider, b: Collider): number {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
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

describe("worldGen (Stage 3A Romanian Macro-Biomes)", () => {
  it("converts world coordinates to chunk indices cleanly across negative boundaries", () => {
    expect(worldToChunk(0, 0)).toEqual({ cx: 0, cz: 0 });
    expect(worldToChunk(15.9, -15.9)).toEqual({ cx: 0, cz: 0 });
    expect(worldToChunk(16.1, 0)).toEqual({ cx: 1, cz: 0 });
    expect(worldToChunk(-16.1, -16.1)).toEqual({ cx: -1, cz: -1 });
  });

  it("is 100% deterministic for a given (seed, cx, cz, playerCount)", () => {
    const a = generateChunk(12345, 3, -2, 1);
    const b = generateChunk(12345, 3, -2, 1);
    expect(a).toEqual(b);
  });

  it("generates Spawn Plaza at (0,0) surrounded by central Bucharest inner ring (r <= 1.6)", () => {
    const seed = 20261217;
    const plaza = generateChunk(seed, 0, 0, 1);
    expect(plaza.biome).toBe("plaza");
    expect(plaza.bearDens).toEqual([]);
    expect(plaza.chests.length).toBeGreaterThanOrEqual(1);
    expect(sampleBiomeAtWorld(seed, 0, 0)).toBe("plaza");

    for (const c of plaza.colliders) {
      const dist = colliderGap(c, { kind: "circle", x: 0, z: 0, r: 0, heightClass: "low" });
      expect(dist).toBeGreaterThanOrEqual(9);
    }

    for (let cx = -1; cx <= 1; cx++) {
      for (let cz = -1; cz <= 1; cz++) {
        if (cx === 0 && cz === 0) continue;
        expect(sampleRawBiome(seed, cx, cz)).toBe("city");
        expect(sampleBiomeAtChunk(seed, cx, cz)).toBe("city");
      }
    }
  });

  it("forms coherent multi-chunk macro-biome regions and reaches all 3 biomes within +-8 chunks", () => {
    const seed = 77777;
    const biomes = new Set<string>();
    let sameNeighborPairs = 0;
    let totalNeighborPairs = 0;

    for (let cx = -8; cx <= 8; cx++) {
      for (let cz = -8; cz <= 8; cz++) {
        const b = sampleRawBiome(seed, cx, cz);
        biomes.add(b);
        if (cx < 8) {
          totalNeighborPairs++;
          if (sampleRawBiome(seed, cx + 1, cz) === b) sameNeighborPairs++;
        }
        if (cz < 8) {
          totalNeighborPairs++;
          if (sampleRawBiome(seed, cx, cz + 1) === b) sameNeighborPairs++;
        }
      }
    }

    expect(biomes.has("city")).toBe(true);
    expect(biomes.has("countryside")).toBe(true);
    expect(biomes.has("mountain")).toBe(true);
    // Coherent macro regions share biomes with orthogonal neighbors far more than random (~33%)
    expect(sameNeighborPairs / totalNeighborPairs).toBeGreaterThanOrEqual(0.55);
  });

  it("places Teleporter Temple at 3.2..4.4 chunks and prefers countryside or mountain", () => {
    const seeds = [1, 42, 0xffffffff, normalizeSeed("Șoșoacă!"), normalizeSeed("")];
    for (let i = 0; i < 45; i++) seeds.push(1000 + i * 7919);

    let nonCityCount = 0;
    for (const seed of seeds) {
      const coord = getTeleporterChunkCoord(seed);
      const dist = Math.hypot(coord.cx, coord.cz);
      expect(dist).toBeGreaterThanOrEqual(3.2 - 1e-6);
      expect(dist).toBeLessThanOrEqual(4.4 + 1e-6);
      if (sampleRawBiome(seed, coord.cx, coord.cz) !== "city") nonCityCount++;

      const chunk = generateChunk(seed, coord.cx, coord.cz, 1);
      expect(chunk.biome).toBe("teleporter");
      expect(chunk.bearDens).toEqual([]);
      const pos = getTeleporterWorldPos(seed);
      expect(sampleBiomeAtWorld(seed, pos.x, pos.z)).toBe("teleporter");
      expect(chunk.colliders.some((c) => c.kind === "circle" && c.x === pos.x && c.z === pos.z && c.r === 1.4)).toBe(
        true,
      );
      const interiorColliders = chunk.colliders.filter((c) => {
        const cx = c.kind === "circle" ? c.x : (c.minX + c.maxX) / 2;
        const cz = c.kind === "circle" ? c.z : (c.minZ + c.maxZ) / 2;
        return Math.abs(cx - pos.x) < 10.5 && Math.abs(cz - pos.z) < 10.5;
      });
      expect(interiorColliders).toHaveLength(1);
    }
    expect(nonCityCount).toBeGreaterThanOrEqual(45);
  });

  it("generates Bucharest connected boulevards with offset intersection heights and taller blocks off roads", () => {
    const chunk = generateChunk(77777, 2, 0, 1);
    // (2, 0) has both even cx and even cz, so if city it should have horizontal and vertical roads
    const cityEven = sampleBiomeAtChunk(77777, 2, 0) === "city" ? chunk : generateChunk(20261217, 1, 0, 1);
    expect(cityEven.biome).toBe("city");
    const roads = cityEven.props.filter((p) => p.kind === "road");
    expect(roads.length).toBeGreaterThanOrEqual(1);

    // Check an even-even city chunk explicitly (find one across seeds)
    let foundIntersection = false;
    for (let s = 1; s <= 20 && !foundIntersection; s++) {
      for (const [cx, cz] of [
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
      ] as const) {
        if (sampleBiomeAtChunk(s, cx, cz) !== "city") continue;
        const c = generateChunk(s, cx, cz, 1);
        const r = c.props.filter((p) => p.kind === "road");
        if (r.length === 2) {
          expect(r[0]!.h).not.toBe(r[1]!.h);
          for (const b of c.props.filter((p) => p.kind === "building")) {
            expect(b.h).toBeGreaterThanOrEqual(4.8);
            expect(b.h).toBeLessThanOrEqual(7.6);
            const lx = b.x - cx * CHUNK_SIZE;
            const lz = b.z - cz * CHUNK_SIZE;
            expect(Math.abs(lx) - b.w / 2).toBeGreaterThanOrEqual(4.2);
            expect(Math.abs(lz) - b.d / 2).toBeGreaterThanOrEqual(4.2);
          }
          foundIntersection = true;
          break;
        }
      }
    }
    expect(foundIntersection).toBe(true);
  });

  it("generates countryside props (haystacks, cottages, grazing animals) and mountain dumpsters + valid bearDens while keeping >= 4.2u corridors across 225 chunks", () => {
    const seed = 77777;
    let sawBuilding = false;
    let sawCar = false;
    let sawHaystack = false;
    let sawCottage = false;
    let sawAnimal = false;
    let sawPine = false;
    let sawCabin = false;
    let mountainCount = 0;
    let soloChests = 0;
    let coopChests = 0;

    for (let cx = -7; cx <= 7; cx++) {
      for (let cz = -7; cz <= 7; cz++) {
        const chunk = generateChunk(seed, cx, cz, 1);
        soloChests += chunk.chests.length;
        coopChests += generateChunk(seed, cx, cz, 4).chests.length;

        const minX = cx * CHUNK_SIZE - CHUNK_SIZE / 2;
        const maxX = cx * CHUNK_SIZE + CHUNK_SIZE / 2;
        const minZ = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
        const maxZ = cz * CHUNK_SIZE + CHUNK_SIZE / 2;

        for (const p of chunk.props) {
          expect(p.h).toBeLessThanOrEqual(8.0 + 1e-6);
          if (p.kind === "building") sawBuilding = true;
          if (p.kind === "car") sawCar = true;
          if (p.kind === "haystack") sawHaystack = true;
          if (p.kind === "cottage") sawCottage = true;
          if (p.kind === "sheep" || p.kind === "cow") sawAnimal = true;
          if (p.kind === "pine") sawPine = true;
          if (p.kind === "cabin") sawCabin = true;
        }

        if (chunk.biome === "mountain") {
          mountainCount++;
          const dumpsters = chunk.props.filter((p) => p.kind === "dumpster");
          expect(dumpsters.length).toBe(1);
          expect(chunk.bearDens.length).toBe(1);
          const den = chunk.bearDens[0]!;
          expect(den.x).toBeGreaterThanOrEqual(minX + MIN_CORRIDOR_GAP / 2 - 1e-4);
          expect(den.x).toBeLessThanOrEqual(maxX - MIN_CORRIDOR_GAP / 2 + 1e-4);
          expect(den.z).toBeGreaterThanOrEqual(minZ + MIN_CORRIDOR_GAP / 2 - 1e-4);
          expect(den.z).toBeLessThanOrEqual(maxZ - MIN_CORRIDOR_GAP / 2 + 1e-4);
          for (const col of chunk.colliders) {
            const gap = colliderGap(col, { kind: "circle", x: den.x, z: den.z, r: 0.95, heightClass: "low" });
            expect(gap).toBeGreaterThanOrEqual(0.1);
          }
        } else {
          expect(chunk.bearDens).toEqual([]);
        }

        for (let i = 0; i < chunk.colliders.length; i++) {
          const a = chunk.colliders[i]!;
          if (a.kind === "circle") {
            expect(a.x - a.r).toBeGreaterThanOrEqual(minX + MIN_CORRIDOR_GAP / 2 - 1e-4);
            expect(a.x + a.r).toBeLessThanOrEqual(maxX - MIN_CORRIDOR_GAP / 2 + 1e-4);
            expect(a.z - a.r).toBeGreaterThanOrEqual(minZ + MIN_CORRIDOR_GAP / 2 - 1e-4);
            expect(a.z + a.r).toBeLessThanOrEqual(maxZ - MIN_CORRIDOR_GAP / 2 + 1e-4);
          } else {
            expect(a.minX).toBeGreaterThanOrEqual(minX + MIN_CORRIDOR_GAP / 2 - 1e-4);
            expect(a.maxX).toBeLessThanOrEqual(maxX - MIN_CORRIDOR_GAP / 2 + 1e-4);
            expect(a.minZ).toBeGreaterThanOrEqual(minZ + MIN_CORRIDOR_GAP / 2 - 1e-4);
            expect(a.maxZ).toBeLessThanOrEqual(maxZ - MIN_CORRIDOR_GAP / 2 + 1e-4);
          }

          for (let j = i + 1; j < chunk.colliders.length; j++) {
            const b = chunk.colliders[j]!;
            expect(colliderGap(a, b)).toBeGreaterThanOrEqual(MIN_CORRIDOR_GAP - 1e-4);
          }
        }
      }
    }

    expect(mountainCount).toBeGreaterThan(10);
    expect(sawBuilding).toBe(true);
    expect(sawCar).toBe(true);
    expect(sawHaystack).toBe(true);
    expect(sawCottage).toBe(true);
    expect(sawAnimal).toBe(true);
    expect(sawPine).toBe(true);
    expect(sawCabin).toBe(true);
    expect(coopChests).toBeGreaterThan(soloChests);
  });

  it("matches rotated mountain dumpster (rotY = PI/2) AABB collider footprint to its 1.6 x 2.8 rotated mesh", () => {
    let checkedRotated = 0;
    for (let cx = -8; cx <= 8; cx++) {
      for (let cz = -8; cz <= 8; cz++) {
        const chunk = generateChunk(77777, cx, cz, 1);
        if (chunk.biome !== "mountain") continue;
        const d = chunk.props.find((p) => p.kind === "dumpster");
        if (!d) continue;
        const col = chunk.colliders.find(
          (c) =>
            c.kind === "aabb" &&
            Math.abs((c.minX + c.maxX) / 2 - d.x) < 1e-3 &&
            Math.abs((c.minZ + c.maxZ) / 2 - d.z) < 1e-3,
        );
        expect(col).toBeDefined();
        if (col && col.kind === "aabb") {
          const isRotated = Math.abs(Math.abs(d.rotY) - Math.PI / 2) < 0.05;
          if (isRotated) {
            checkedRotated++;
            expect(col.maxX - col.minX).toBeCloseTo(1.6, 3);
            expect(col.maxZ - col.minZ).toBeCloseTo(2.8, 3);
          } else {
            expect(col.maxX - col.minX).toBeCloseTo(2.8, 3);
            expect(col.maxZ - col.minZ).toBeCloseTo(1.6, 3);
          }
        }
      }
    }
    expect(checkedRotated).toBeGreaterThan(0);
  });
});
