import { describe, expect, it } from "vitest";
import {
  ENEMY_ARCHETYPES,
  MAX_LIVE_ENEMIES,
  getCoopMultipliers,
  getDifficultyTier,
  pickEnemyKind,
  pickSpawnPosition,
} from "./director";
import { createRng } from "./prng";
import type { Collider } from "./types";

describe("director", () => {
  it("advances difficulty tiers at 0s, 75s, 150s, and 225s with monotonic hpScale", () => {
    const t0 = getDifficultyTier(0);
    const t1 = getDifficultyTier(75);
    const t2 = getDifficultyTier(150);
    const t3 = getDifficultyTier(225);
    expect(t0.id).toBe("usor");
    expect(t1.id).toBe("mediu");
    expect(t2.id).toBe("greu");
    expect(t3.id).toBe("haos");
    expect(t0.hpScale).toBeCloseTo(1, 5);
    expect(t1.hpScale).toBeGreaterThan(t0.hpScale);
    expect(t2.hpScale).toBeGreaterThan(t1.hpScale);
    expect(t3.hpScale).toBeGreaterThan(t2.hpScale);
  });

  it("computes 1–4 player co-op HP and spawn multipliers cleanly", () => {
    expect(getCoopMultipliers(1)).toEqual({ hpMult: 1, spawnMult: 1 });
    const m4 = getCoopMultipliers(4);
    expect(m4.hpMult).toBeCloseTo(2.35, 4);
    expect(m4.spawnMult).toBeCloseTo(2.05, 4);
    expect(MAX_LIVE_ENEMIES).toBe(120);
  });

  it("unlocks dragon archetypes progressively by elapsed time", () => {
    const rng = createRng(123);
    const early = new Set<string>();
    for (let i = 0; i < 40; i++) early.add(pickEnemyKind(rng, 10));
    expect([...early]).toEqual(["forest"]);

    const late = new Set<string>();
    for (let i = 0; i < 120; i++) late.add(pickEnemyKind(rng, 150));
    expect(late.has("forest")).toBe(true);
    expect(late.has("sand")).toBe(true);
    expect(late.has("ice")).toBe(true);
    expect(late.has("fire")).toBe(true);
    expect(ENEMY_ARCHETYPES.boss.ignoreLow).toBe(true);
    expect(ENEMY_ARCHETYPES.boss.scale).toBeCloseTo(2.4, 3);
  });

  it("picks valid off-screen spawn points in [26, 36] radius outside colliders", () => {
    const rng = createRng(55);
    const blockers: Collider[] = [{ kind: "aabb", minX: 25, maxX: 37, minZ: -5, maxZ: 5, heightClass: "tall" }];
    for (let i = 0; i < 30; i++) {
      const pos = pickSpawnPosition(rng, 0, 0, blockers);
      expect(pos).not.toBeNull();
      const d = Math.hypot(pos!.x, pos!.z);
      expect(d).toBeGreaterThanOrEqual(25.9);
      expect(d).toBeLessThanOrEqual(36.1);
    }
  });
});
