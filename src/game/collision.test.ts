import { describe, expect, it } from "vitest";
import { distanceToWall, moveCircleSubstepped, resolveCircleWorld, segmentHitsCollider, SpatialHashGrid } from "./collision";
import type { Collider } from "./types";

describe("collision", () => {
  const car: Collider = { kind: "aabb", minX: 4, maxX: 5.3, minZ: -1.3, maxZ: 1.3, heightClass: "low" };
  const building: Collider = { kind: "aabb", minX: 10, maxX: 15, minZ: -3, maxZ: 3, heightClass: "tall" };
  const pillar: Collider = { kind: "circle", x: -4, z: 0, r: 0.8, heightClass: "tall" };

  it("pushes a circle cleanly out of AABB and circle colliders", () => {
    const outAabb = resolveCircleWorld(4.1, 0, 0.72, [car]);
    expect(outAabb.hit).toBe(true);
    expect(outAabb.x).toBeLessThanOrEqual(4 - 0.72 + 1e-4);

    const outCircle = resolveCircleWorld(-3.4, 0, 0.72, [pillar]);
    expect(outCircle.hit).toBe(true);
    expect(Math.hypot(outCircle.x - pillar.x, outCircle.z - pillar.z)).toBeGreaterThanOrEqual(0.8 + 0.72 - 1e-4);
  });

  it("lets flying bosses ignore low cover while still colliding with tall structures", () => {
    const overCar = resolveCircleWorld(4.6, 0, 1.35, [car, building], true);
    expect(overCar.hit).toBe(false);
    expect(overCar.x).toBeCloseTo(4.6, 5);

    const intoBuilding = resolveCircleWorld(9.5, 0, 1.35, [car, building], true);
    expect(intoBuilding.hit).toBe(true);
    expect(intoBuilding.x).toBeLessThanOrEqual(10 - 1.35 + 1e-4);
  });

  it("prevents high-speed dash tunneling through a parked car", () => {
    // 25 u/s dash across a thin 1.3 u car in a single big 0.24 s delta = 6.0 u travel
    const moved = moveCircleSubstepped(2.5, 0, 6.0, 0, 0.72, [car], false);
    expect(moved.hit).toBe(true);
    expect(moved.x).toBeLessThanOrEqual(4 - 0.72 + 1e-3);
  });

  it("settles cleanly at a corner of two adjacent AABBs without wedging inside either", () => {
    const wallA: Collider = { kind: "aabb", minX: 2, maxX: 6, minZ: -4, maxZ: 0, heightClass: "tall" };
    const wallB: Collider = { kind: "aabb", minX: -4, maxX: 2, minZ: 0, maxZ: 4, heightClass: "tall" };
    const res = resolveCircleWorld(2.1, 0.1, 0.72, [wallA, wallB]);
    expect(res.hit).toBe(true);
    // Distance from circle center to both boxes must be >= radius
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    for (const box of [wallA, wallB]) {
      if (box.kind !== "aabb") continue;
      const cx = clamp(res.x, box.minX, box.maxX);
      const cz = clamp(res.z, box.minZ, box.maxZ);
      expect(Math.hypot(res.x - cx, res.z - cz)).toBeGreaterThanOrEqual(0.72 - 1e-3);
    }
  });

  it("detects projectile segment hits against circles and AABBs", () => {
    expect(segmentHitsCollider(0, 0, 8, 0, 0.15, [car])).toBe(true);
    expect(segmentHitsCollider(0, 0, 8, 0, 0.15, [car], true)).toBe(false);
    expect(segmentHitsCollider(0, 3, 8, 3, 0.15, [car])).toBe(false);
    expect(segmentHitsCollider(-8, 0, 0, 0, 0.15, [pillar])).toBe(true);
  });

  it("queries nearby entities accurately across negative and positive grid cells", () => {
    const grid = new SpatialHashGrid<{ id: number; x: number; z: number }>(4);
    const items = [
      { id: 1, x: -0.5, z: -0.5 },
      { id: 2, x: 0.5, z: 0.5 },
      { id: 3, x: 12, z: -9 },
    ];
    for (const item of items) grid.insert(item);
    const out: { id: number; x: number; z: number }[] = [];
    grid.query(0, 0, 2.5, out);
    expect(out.map((e) => e.id).sort()).toEqual([1, 2]);
  });

  it("keeps no cells after clear, so a long-lived server never slows down as players explore", () => {
    const grid = new SpatialHashGrid<{ x: number; z: number }>(4);
    const cells = (grid as unknown as { cells: Map<number, unknown> }).cells;
    for (let i = 0; i < 500; i++) {
      grid.clear();
      grid.insert({ x: i * 10, z: 0 });
    }
    expect(cells.size).toBe(1);
    grid.clear();
    expect(cells.size).toBe(0);
    expect(grid.query(4990, 0, 5, [])).toEqual([]);
  });

  it("looks as far as the first house, and lets columns block only the light", () => {
    const house: Collider = { kind: "aabb", minX: 10, maxX: 14, minZ: -3, maxZ: 3, heightClass: "tall" };
    const column: Collider = { kind: "circle", x: 5, z: 0, r: 0.7, heightClass: "tall" };
    const car: Collider = { kind: "aabb", minX: 2, maxX: 4, minZ: -1, maxZ: 1, heightClass: "low" };
    const walls = [car, house, column];
    expect(distanceToWall(0, 0, 1, 0, walls)).toBeCloseTo(10, 5);
    expect(distanceToWall(0, 0, 1, 0, walls, true)).toBeCloseTo(4.3, 5);
    // Just past the column, and behind the back
    expect(distanceToWall(0, 0.8, 1, 0, walls, true)).toBeCloseTo(10, 5);
    expect(distanceToWall(0, 0, -1, 0, walls, true)).toBe(Infinity);
  });
});
