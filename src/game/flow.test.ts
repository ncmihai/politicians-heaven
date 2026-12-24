import { describe, expect, it } from "vitest";
import { BRIDGES, inWater, onBridge, riverDistance } from "./city";
import { moveCircleSubstepped } from "./collision";
import { FlowField } from "./flow";
import type { ChunkBlueprint } from "./types";
import { chunkKey, generateChunk, worldToChunk } from "./worldGen";

function cityAround(x: number, z: number, seed = 42): Record<string, ChunkBlueprint> {
  const { cx, cz } = worldToChunk(x, z);
  const out: Record<string, ChunkBlueprint> = {};
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) out[chunkKey(cx + i, cz + j)] = generateChunk(seed, cx + i, cz + j);
  return out;
}

/** Walks from one point to another the way an enemy does; returns every step. */
function walk(from: { x: number; z: number }, to: { x: number; z: number }, seconds: number, seed = 42): { x: number; z: number }[] {
  const chunks = cityAround(to.x, to.z, seed);
  const walls = Object.values(chunks).flatMap((c) => c.colliders);
  const flow = new FlowField();
  flow.update(to.x, to.z, chunks, true);
  const path = [{ ...from }];
  let { x, z } = from;
  for (let t = 0; t < seconds; t += 1 / 60) {
    const d = Math.hypot(to.x - x, to.z - z);
    if (d < 1.2) break;
    const way = flow.towards(x, z, to.x, to.z) ?? { x: (to.x - x) / d, z: (to.z - z) / d };
    const speed = 6 * (flow.isWet(x, z) ? 0.55 : 1);
    ({ x, z } = moveCircleSubstepped(x, z, (way.x * speed) / 60, (way.z * speed) / 60, 0.72, walls));
    path.push({ x, z });
  }
  return path;
}

describe("the way of the horde", () => {
  it("goes around houses instead of pushing against them", () => {
    // Across blocks of the old town, from many sides
    const to = { x: 48, z: -16 };
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI * 2) / 12;
      const street = { x: Math.round((to.x + Math.cos(a) * 34 - 16) / 32) * 32 + 16, z: Math.round((to.z + Math.sin(a) * 34 - 16) / 32) * 32 + 16 };
      const end = walk(street, to, 25).at(-1)!;
      expect(Math.hypot(end.x - to.x, end.z - to.z), JSON.stringify(street)).toBeLessThan(1.5);
    }
  });

  it("takes the bridge when one is near, rather than wade", () => {
    const b = BRIDGES.find((q) => Math.abs(q.x - 196) < 14 && Math.abs(q.z - 78) < 14)!;
    // Both ends off to the side of the bridge, on opposite banks
    const side = { x: -b.dz, z: b.dx };
    const from = { x: b.x - b.dx * 18 + side.x * 9, z: b.z - b.dz * 18 + side.z * 9 };
    const to = { x: b.x + b.dx * 18 + side.x * 9, z: b.z + b.dz * 18 + side.z * 9 };
    const path = walk(from, to, 25);
    const end = path.at(-1)!;
    expect(Math.hypot(end.x - to.x, end.z - to.z)).toBeLessThan(2);
    expect(path.some((p) => onBridge(p.x, p.z) && riverDistance(p.x, p.z) < 2)).toBe(true);
    expect(path.filter((p) => inWater(p.x, p.z)).length).toBeLessThan(path.length * 0.1);
  });

  it("finds its way to a player pressed into a corner, where no enemy would fit", () => {
    // Found by trying 40 000 places: from these, the horde once saw no way in at all, and none of them ever came
    for (const [seed, x, z] of [[914089, 116.4, 489.6], [881607, 169.7, 468.4], [849963, 185.2, 460], [849963, 185.5, 460]] as const) {
      const chunks = cityAround(x, z, seed);
      const flow = new FlowField();
      flow.update(x, z, chunks, true);
      const around = Array.from({ length: 24 }, (_, k) => ({ x: x + Math.cos((k * Math.PI) / 12) * 26, z: z + Math.sin((k * Math.PI) / 12) * 26 }));
      const from = around.filter((p) => Number.isFinite(flow.distance(p.x, p.z)));
      expect(from.length, `${seed} ${x},${z}`).toBeGreaterThan(5);
      const end = walk(from[0]!, { x, z }, 30, seed).at(-1)!;
      expect(Math.hypot(end.x - x, end.z - z), `${seed} ${x},${z}`).toBeLessThan(2);
    }
  });

  it("knows how far it is on foot, and where to run away to", () => {
    const at = { x: 48, z: -16 };
    const flow = new FlowField();
    flow.update(at.x, at.z, cityAround(at.x, at.z), true);
    expect(flow.distance(at.x, at.z)).toBe(0);
    expect(flow.distance(at.x + 20, at.z)).toBeGreaterThanOrEqual(18);
    expect(flow.distance(at.x + 500, at.z)).toBe(Infinity);
    const anywhere = { ...at, radius: 200 };
    expect(flow.away(at.x + 6, at.z, anywhere)!.x).toBeGreaterThan(0.3);
    // Past the edge of their own turf they turn back, even towards whoever chases them
    expect(flow.away(at.x + 14, at.z, { ...at, radius: 4 })!.x).toBeLessThan(-0.3);
  });
});
