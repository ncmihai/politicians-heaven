import { describe, expect, it } from "vitest";
import { BRIDGES, DISTRICTS, HILLS, LAKE, LANDMARKS, METRO, METRO_RADIUS, PLACES, RAIL, RIVER, RIVER_HALF, ROADS, STATIONS, areaAt, clampToCity, distToLine, edgeShare, groundAt, inWater, onBridge, riverDistance, waterDepth } from "./city";
import type { Collider } from "./types";
import { CHUNK_SIZE, MIN_CORRIDOR_GAP, biomeAt, biomeOfChunk, chunkKey, colliderGap, generateChunk, isReachable, openSpotNear, worldToChunk } from "./worldGen";

const SEEDS = [1, 42, 77, 1234, 987654];

function everyChunk(visit: (cx: number, cz: number) => void): void {
  for (let cx = -5; cx <= 15; cx++) for (let cz = -10; cz <= 17; cz++) visit(cx, cz);
}

/** Everywhere somebody with this radius can walk to from Gara de Nord, on a grid of one cell per metre. */
function walkable(seed: number, radius: number): (x: number, z: number) => boolean {
  const CELL = 1;
  const free = (x: number, z: number): boolean => {
    if (edgeShare(x, z) > 0.98) return false;
    const { cx, cz } = worldToChunk(x, z);
    const probe: Collider = { kind: "circle", x, z, r: radius, heightClass: "low" };
    return generateChunk(seed, cx, cz).colliders.every((c) => colliderGap(c, probe) > 0);
  };
  const key = (i: number, j: number): number => (i + 2048) * 4096 + j + 2048;
  const seen = new Set<number>([key(0, 0)]);
  const queue: [number, number][] = [[0, 0]];
  while (queue.length > 0) {
    const [i, j] = queue.pop()!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const k = key(i + di, j + dj);
      if (seen.has(k) || !free((i + di) * CELL, (j + dj) * CELL)) continue;
      seen.add(k);
      queue.push([i + di, j + dj]);
    }
  }
  return (x, z) => [0, 1, 2].some((r) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => seen.has(key(Math.round(x / CELL) + a!, Math.round(z / CELL) + b!))));
}

describe("Bucharest", () => {
  it("keeps its places in their real directions from the Parliament", () => {
    const { parlament, pipera, victoria, berceni, justitie } = STATIONS;
    for (const north of [pipera, victoria, justitie]) expect(north.z).toBeLessThan(parlament.z);
    expect(berceni.z).toBeGreaterThan(parlament.z + 200);
    expect(PLACES.carol.z).toBeGreaterThan(parlament.z + 100);
    expect(PLACES.cotroceni.x).toBeLessThan(parlament.x - 150);
    expect(PLACES.obor.x).toBeGreaterThan(parlament.x + 150);
    // M2 really joins Pipera to Berceni
    expect([METRO[0]!.id, METRO[METRO.length - 1]!.id]).toEqual(["pipera", "berceni"]);
  });

  it("puts everything inside its edge, and nobody can walk over it", () => {
    for (const s of [...Object.values(STATIONS), ...Object.values(PLACES), ...METRO, ...LANDMARKS]) expect(edgeShare(s.x, s.z), JSON.stringify(s)).toBeLessThan(0.95);
    for (const [x, z] of [[2000, 0], [-900, 700], [160, -5000]] as const) {
      const kept = clampToCity(x, z, 0.7);
      expect(edgeShare(kept.x, kept.z)).toBeLessThan(1);
      expect(edgeShare(kept.x, kept.z)).toBeGreaterThan(0.99);
    }
    expect(clampToCity(10, 20)).toEqual({ x: 10, z: 20 });
  });

  it("lets every road over the river on a bridge", () => {
    expect(BRIDGES.length).toBeGreaterThanOrEqual(6);
    for (const b of BRIDGES) {
      expect(riverDistance(b.x, b.z)).toBeLessThan(0.1);
      expect(inWater(b.x, b.z)).toBe(false);
      // Dry from bank to bank along the road
      for (const s of [-1, 1]) {
        const end = { x: b.x + b.dx * b.half * s, z: b.z + b.dz * b.half * s };
        expect(riverDistance(end.x, end.z)).toBeGreaterThan(RIVER_HALF);
      }
    }
    for (const road of ROADS) {
      for (let i = 0; i + 1 < road.points.length; i++) {
        const [a, b] = [road.points[i]!, road.points[i + 1]!];
        for (let t = 0; t <= 1; t += 0.01) expect(inWater(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t), road.name).toBe(false);
      }
    }
  });

  it("has a wet, flat river and dry hills that end before it", () => {
    for (let i = 0; i + 1 < RIVER.length; i++) {
      const x = (RIVER[i]!.x + RIVER[i + 1]!.x) / 2;
      const z = (RIVER[i]!.z + RIVER[i + 1]!.z) / 2;
      expect(groundAt(x, z)).toBeLessThan(0.05);
      if (!onBridge(x, z)) expect(waterDepth(x, z)).toBeGreaterThan(0.9);
    }
    expect(inWater(LAKE.x, LAKE.z)).toBe(true);
    // The square in front of the Parliament is flat, on top of its hill
    const { x, z } = STATIONS.parlament;
    const top = groundAt(x, z);
    expect(top).toBeCloseTo(HILLS[0]!.h, 5);
    for (let a = 0; a < 6.3; a += 0.4) expect(groundAt(x + Math.cos(a) * 16, z + Math.sin(a) * 16)).toBeCloseTo(top, 1);
  });

  it("has a park where the map was empty: Parcul Carol", () => {
    expect(areaAt(PLACES.carol.x, PLACES.carol.z).name).toBe("Parcul Carol");
    let trees = 0;
    for (let cx = 1; cx <= 3; cx++) for (let cz = 9; cz <= 11; cz++) {
      const chunk = generateChunk(42, cx, cz);
      expect(chunk.biome).toBe("parc");
      trees += chunk.props.filter((p) => p.kind === "tree").length;
    }
    expect(trees).toBeGreaterThan(30);
  });
});

describe("worldGen", () => {
  it("converts world coordinates to chunk indices cleanly across negative boundaries", () => {
    expect(worldToChunk(0, 0)).toEqual({ cx: 0, cz: 0 });
    expect(worldToChunk(15.9, -15.9)).toEqual({ cx: 0, cz: 0 });
    expect(worldToChunk(16, -16.1)).toEqual({ cx: 1, cz: -1 });
    expect(chunkKey(-2, 3)).toBe("-2,3");
  });

  it("builds the same chunk for the same seed, and other houses for another", () => {
    const strip = (seed: number): string => JSON.stringify([4, 5, 6, 7].map((cx) => generateChunk(seed, cx, -3).props));
    expect(strip(7)).toBe(strip(7));
    expect(strip(7)).not.toBe(strip(8));
  });

  it("starts at the station square and keeps the polling squares open", () => {
    expect(biomeOfChunk(0, 0)).toBe("plaza");
    expect(generateChunk(1, 0, 0).colliders).toHaveLength(0);
    for (const s of Object.values(STATIONS)) {
      expect([s.x % CHUNK_SIZE, s.z % CHUNK_SIZE].map(Math.abs)).toEqual([0, 0]);
      expect(biomeAt(s.x, s.z)).toBe("teleporter");
      for (const seed of SEEDS) {
        const chunk = generateChunk(seed, s.x / CHUNK_SIZE, s.z / CHUNK_SIZE);
        const inside = chunk.colliders.filter((c) => colliderGap(c, { kind: "circle", x: s.x, z: s.z, r: 10.5, heightClass: "low" }) < 0);
        expect(inside, s.name).toHaveLength(1);
        expect(chunk.chests.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("leaves the boulevards, the river and the railway free", () => {
    for (const seed of SEEDS.slice(0, 2)) {
      everyChunk((cx, cz) => {
        for (const p of generateChunk(seed, cx, cz).props) {
          if (["plazaTile", "teleporter", "streetlamp", "bench", "column"].includes(p.kind)) continue;
          expect(riverDistance(p.x, p.z), p.kind).toBeGreaterThan(RIVER_HALF + 2);
          expect(Math.abs(p.x - RAIL.x), p.kind).toBeGreaterThan(RAIL.half + 1);
          for (const road of ROADS) expect(distToLine(p.x, p.z, road.points), `${p.kind} pe ${road.name}`).toBeGreaterThan(6.5);
        }
      });
    }
  });

  it("never leaves a gap somebody could get stuck in", () => {
    for (const seed of SEEDS) {
      everyChunk((cx, cz) => {
        const walls = generateChunk(seed, cx, cz).colliders;
        for (let i = 0; i < walls.length; i++) {
          for (let j = i + 1; j < walls.length; j++) {
            const gap = colliderGap(walls[i]!, walls[j]!);
            // Either wide enough for everyone, or closed: a car against its house
            expect(gap >= MIN_CORRIDOR_GAP - 1e-6 || gap <= 0.6, `${cx},${cz}: ${gap}`).toBe(true);
          }
        }
      });
    }
  });

  it("lets even a Moderator TV with his desk walk from Gara de Nord to every station, place and metro stop", () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const can = walkable(seed, 1.05);
      for (const id of DISTRICTS) expect(can(STATIONS[id].x + 6, STATIONS[id].z + 6), id).toBe(true);
      expect(can(STATIONS.parlament.x + 6, STATIONS.parlament.z + 6)).toBe(true);
      for (const p of Object.values(PLACES)) expect(can(p.x, p.z), p.id).toBe(true);
      for (const m of METRO) expect(can(m.x, m.z), m.id).toBe(true);
    }
  });

  it("puts chests on dry, open ground, more of them for a team", () => {
    let solo = 0;
    let team = 0;
    everyChunk((cx, cz) => {
      const chunk = generateChunk(42, cx, cz);
      solo += chunk.chests.length;
      team += generateChunk(42, cx, cz, 4).chests.length;
      for (const c of chunk.chests) if (chunk.biome !== "plaza") expect(isReachable(c.x, c.z, 0.9, chunk.colliders)).toBe(true);
    });
    expect(solo).toBeGreaterThan(60);
    expect(team).toBeGreaterThan(solo);
  });

  it("never puts a chest where F already does something else", () => {
    const taken = [...Object.values(PLACES), ...METRO.map((m) => ({ ...m, radius: METRO_RADIUS }))];
    for (let seed = 1; seed <= 40; seed++) {
      for (const place of taken) {
        const { cx, cz } = worldToChunk(place.x, place.z);
        for (const chest of generateChunk(seed, cx, cz, 4).chests) expect(Math.hypot(chest.x - place.x, chest.z - place.z), `${seed} ${place.id}`).toBeGreaterThan(place.radius);
      }
    }
  });

  it("keeps the bears in the forest next to the zoo, with room around their bins", () => {
    let dens = 0;
    for (const seed of SEEDS) {
      everyChunk((cx, cz) => {
        const chunk = generateChunk(seed, cx, cz);
        if (chunk.bearDens.length > 0) expect(chunk.biome).toBe("padure");
        for (const den of chunk.bearDens) {
          dens++;
          for (const c of chunk.colliders) expect(colliderGap(c, { kind: "circle", x: den.x, z: den.z, r: 0.95, heightClass: "low" })).toBeGreaterThan(0.2);
        }
      });
    }
    expect(dens).toBeGreaterThan(5);
  });

  it("finds an open spot next to any point asked for", () => {
    for (const [x, z] of [[LAKE.x, LAKE.z], [184, 80], [110, 166], [RAIL.x, 100], [300, 300]] as const) {
      const s = openSpotNear(42, x, z);
      const { cx, cz } = worldToChunk(s.x, s.z);
      expect(isReachable(s.x, s.z, 1, generateChunk(42, cx, cz).colliders)).toBe(true);
    }
  });
});
