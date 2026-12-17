import { describe, expect, it } from "vitest";
import { normalizeSeed } from "./prng";
import type { Collider } from "./types";
import {
  CHUNK_SIZE,
  MIN_CORRIDOR_GAP,
  generateChunk,
  getTeleporterChunkCoord,
  getTeleporterWorldPos,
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

describe("worldGen", () => {
  it("converts world coordinates to chunk indices cleanly across negative boundaries", () => {
    expect(worldToChunk(0, 0)).toEqual({ cx: 0, cz: 0 });
    expect(worldToChunk(15.9, -15.9)).toEqual({ cx: 0, cz: 0 });
    expect(worldToChunk(16.1, 0)).toEqual({ cx: 1, cz: 0 });
    expect(worldToChunk(-16.1, -16.1)).toEqual({ cx: -1, cz: -1 });
  });

  it("is 100% deterministic for a given (seed, cx, cz, playerCount)", () => {
    const a = generateChunk(12345, 2, -1, 1);
    const b = generateChunk(12345, 2, -1, 1);
    expect(a).toEqual(b);
  });

  it("generates an open Spawn Plaza at (0, 0) with a starter chest and zero obstacles near origin", () => {
    const plaza = generateChunk(20261217, 0, 0, 1);
    expect(plaza.biome).toBe("plaza");
    expect(plaza.chests.length).toBeGreaterThanOrEqual(1);
    for (const c of plaza.colliders) {
      const dist = colliderGap(c, { kind: "circle", x: 0, z: 0, r: 0, heightClass: "low" });
      expect(dist).toBeGreaterThanOrEqual(9);
    }
  });

  it("places exactly one Teleporter Temple at distance 2.2..3.2 chunks across diverse seeds", () => {
    const seeds = [1, 42, 0xffffffff, normalizeSeed("Șoșoacă!"), normalizeSeed("")];
    for (let i = 0; i < 45; i++) seeds.push(1000 + i * 7919);

    for (const seed of seeds) {
      const coord = getTeleporterChunkCoord(seed);
      const dist = Math.hypot(coord.cx, coord.cz);
      expect(dist).toBeGreaterThanOrEqual(2.2 - 1e-6);
      expect(dist).toBeLessThanOrEqual(3.2 + 1e-6);

      const chunk = generateChunk(seed, coord.cx, coord.cz, 1);
      expect(chunk.biome).toBe("teleporter");
      const pos = getTeleporterWorldPos(seed);
      expect(chunk.colliders.some((c) => c.kind === "circle" && c.x === pos.x && c.z === pos.z && c.r === 1.4)).toBe(
        true,
      );
      // Open 26x26 interior: only the center monolith is inside [-10.5, 10.5] of chunk center
      const interiorColliders = chunk.colliders.filter((c) => {
        const cx = c.kind === "circle" ? c.x : (c.minX + c.maxX) / 2;
        const cz = c.kind === "circle" ? c.z : (c.minZ + c.maxZ) / 2;
        return Math.abs(cx - pos.x) < 10.5 && Math.abs(cz - pos.z) < 10.5;
      });
      expect(interiorColliders).toHaveLength(1);
    }
  });

  it("produces cities (with cars), temples, and parks, caps prop height <= 4.2, and guarantees >= 4.2u corridors", () => {
    const biomes = new Set<string>();
    let sawCar = false;
    let sawBuilding = false;
    let soloChests = 0;
    let coopChests = 0;

    for (let cx = -3; cx <= 3; cx++) {
      for (let cz = -3; cz <= 3; cz++) {
        const chunk = generateChunk(77777, cx, cz, 1);
        biomes.add(chunk.biome);
        soloChests += chunk.chests.length;
        coopChests += generateChunk(77777, cx, cz, 4).chests.length;

        const minX = cx * CHUNK_SIZE - CHUNK_SIZE / 2;
        const maxX = cx * CHUNK_SIZE + CHUNK_SIZE / 2;
        const minZ = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
        const maxZ = cz * CHUNK_SIZE + CHUNK_SIZE / 2;

        for (const p of chunk.props) {
          expect(p.h).toBeLessThanOrEqual(4.2 + 1e-6);
          if (p.kind === "car") sawCar = true;
          if (p.kind === "building") sawBuilding = true;
        }

        for (let i = 0; i < chunk.colliders.length; i++) {
          const a = chunk.colliders[i]!;
          // Border clearance >= MIN_CORRIDOR_GAP / 2 guarantees cross-chunk corridors >= MIN_CORRIDOR_GAP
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

    expect(biomes.has("city")).toBe(true);
    expect(biomes.has("temple")).toBe(true);
    expect(biomes.has("park")).toBe(true);
    expect(sawCar).toBe(true);
    expect(sawBuilding).toBe(true);
    expect(coopChests).toBeGreaterThan(soloChests);
  });
});
