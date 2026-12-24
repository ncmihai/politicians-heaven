import { describe, expect, it } from "vitest";
import {
  DISASTER_AT_MIN,
  ENEMY_ARCHETYPES,
  HANDCUFF_FUSE_DURATION,
  MAX_LIVE_ENEMIES,
  getCoopMultipliers,
  getDifficultyTier,
  objectiveNeeded,
  bossHpForStage,
  getStageMultipliers,
  isBossKind,
  pickEnemyKind,
  pickSpawnPosition,
} from "./director";
import { createRng } from "./prng";
import type { Collider } from "./types";

describe("director (Stage 3B+3C Journalists, Handcuffs & Bosses)", () => {
  it("asks each district for something else, and more in the second stage, in later cycles and from bigger teams", () => {
    const solo = (["signatures", "conference", "files", "thieves", "editors"] as const).map((o) => [1, 2, 4].map((stage) => objectiveNeeded(o, stage, 1)));
    expect(solo).toEqual([[100, 130, 160], [45, 55, 55], [5, 6, 6], [6, 8, 7], [4, 4, 5]]);
    for (const players of [1, 2, 3, 4]) expect(objectiveNeeded("signatures", 1, players)).toBe(Math.round(100 * getCoopMultipliers(players).spawnMult));
    expect(objectiveNeeded("thieves", 1, 4)).toBe(12);
    expect(objectiveNeeded("editors", 3, 4)).toBe(5);
    expect(objectiveNeeded("signatures", 31, 1)).toBe(200);
  });

  it("advances difficulty tiers at 0s, 75s, 150s, and 225s with monotonic hpScale", () => {
    const t0 = getDifficultyTier(0);
    const t1 = getDifficultyTier(75);
    const t2 = getDifficultyTier(150);
    const t3 = getDifficultyTier(225);
    expect(t0.id).toBe("usor");
    expect(t1.id).toBe("mediu");
    expect(t2.id).toBe("greu");
    expect(t3.id).toBe("haos");
    // Late enemies are faster and hit harder; the disaster phase makes sure no run lasts forever
    const late = getDifficultyTier(DISASTER_AT_MIN * 60);
    expect(late.id).toBe("dezastru");
    expect(late.speedScale).toBeGreaterThan(t3.speedScale);
    expect(late.dmgScale).toBeGreaterThan(t3.dmgScale);
    const reporter = ENEMY_ARCHETYPES.reporter.speed;
    expect(reporter * late.speedScale).toBeLessThan(10);
    expect(reporter * getDifficultyTier(19 * 60).speedScale).toBeGreaterThan(12);
    expect(t0.hpScale).toBeCloseTo(1, 5);
    expect(t1.hpScale).toBeGreaterThan(t0.hpScale);
    expect(t2.hpScale).toBeGreaterThan(t1.hpScale);
    expect(t3.hpScale).toBeGreaterThan(t2.hpScale);
  });

  it("computes 1–4 player co-op HP and spawn multipliers cleanly", () => {
    expect(getCoopMultipliers(1)).toEqual({ hpMult: 1, spawnMult: 1, bossHpMult: 1 });
    // Four players deal four times the damage, so the horde's total HP has to grow at least as fast
    for (const n of [2, 3, 4]) {
      const m = getCoopMultipliers(n);
      expect(m.hpMult * m.spawnMult).toBeGreaterThan(n);
      expect(m.hpMult).toBeGreaterThan(getCoopMultipliers(n - 1).hpMult);
    }
    expect(getCoopMultipliers(9)).toEqual(getCoopMultipliers(4));
    expect(MAX_LIVE_ENEMIES).toBe(120);
  });

  it("unlocks journalist archetypes and rare winged handcuffs progressively with zero dragons", () => {
    expect(HANDCUFF_FUSE_DURATION).toBeCloseTo(0.52, 4);
    for (const arch of Object.values(ENEMY_ARCHETYPES)) {
      expect(arch.name).not.toMatch(/dragon/i);
    }

    const rng = createRng(123);
    const early = new Set<string>();
    for (let i = 0; i < 40; i++) early.add(pickEnemyKind(rng, 10, 1));
    expect([...early]).toEqual(["reporter"]);

    const mid = new Set<string>();
    for (let i = 0; i < 200; i++) mid.add(pickEnemyKind(rng, 50, 1));
    expect(mid.has("reporter")).toBe(true);
    expect(mid.has("paparazzi")).toBe(true);
    expect(mid.has("handcuff")).toBe(true);
    expect(mid.has("cameraman")).toBe(false);

    const late = new Set<string>();
    for (let i = 0; i < 300; i++) late.add(pickEnemyKind(rng, 150, 1));
    expect(late.has("reporter")).toBe(true);
    expect(late.has("paparazzi")).toBe(true);
    expect(late.has("anchor")).toBe(true);
    expect(late.has("cameraman")).toBe(true);
    expect(late.has("handcuff")).toBe(true);

    expect(ENEMY_ARCHETYPES.handcuff.ignoreLow).toBe(true);
    expect(ENEMY_ARCHETYPES.mediaBoss.ignoreLow).toBe(true);
    expect(ENEMY_ARCHETYPES.justiceBoss.ignoreLow).toBe(true);
    expect(ENEMY_ARCHETYPES.iliescu.baseHp).toBeGreaterThan(3 * ENEMY_ARCHETYPES.mediaBoss.baseHp);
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

  it("exposes isBossKind, stage multipliers, and stage >= 2 unlock", () => {
    expect(isBossKind("mediaBoss")).toBe(true);
    expect(isBossKind("justiceBoss")).toBe(true);
    expect(isBossKind("iliescu")).toBe(true);
    expect(isBossKind("smecher")).toBe(true);
    expect(isBossKind("cocalar")).toBe(false);
    expect(isBossKind("editor")).toBe(false);
    expect(isBossKind("reporter")).toBe(false);
    expect(isBossKind("handcuff")).toBe(false);
    expect(isBossKind("bear")).toBe(false);

    const m3 = getStageMultipliers(3);
    expect(m3.hpMult).toBeCloseTo(2, 4);
    expect(m3.spawnMult).toBeCloseTo(1.28, 4);
    expect(m3.dmgMult).toBeCloseTo(1.6, 4);

    const rng2 = createRng(77);
    const s2 = new Set(Array.from({ length: 120 }, () => pickEnemyKind(rng2, 5, 2)));
    expect(s2.has("reporter")).toBe(true);
    expect(s2.has("cameraman")).toBe(true);
    expect(s2.has("handcuff")).toBe(true);
  });

  it("defines ENEMY_ARCHETYPES.bear with spec stats and never rolls bear/editor/boss in pickEnemyKind", () => {
    expect(ENEMY_ARCHETYPES.bear).toMatchObject({
      kind: "bear",
      name: "Urs Carpatin",
      baseHp: 185,
      speed: 6.2,
      damage: 20,
      radius: 0.95,
      scale: 1.25,
      xpValue: 45,
      goldValue: 22,
      knockbackResist: 0.55,
      ignoreLow: false,
      turnRate: 2.6,
    });
    const rng = createRng(999);
    for (let stage = 1; stage <= 3; stage++) {
      for (let i = 0; i < 200; i++) {
        const k = pickEnemyKind(rng, i * 2, stage);
        expect(k).not.toBe("bear");
        expect(k).not.toBe("editor");
        expect(isBossKind(k)).toBe(false);
      }
    }
  });
});

describe("bosses", () => {
  it("makes the second boss tougher, whoever it is", () => {
    expect([1, 2, 3, 4, 5].map(bossHpForStage)).toEqual([1, 1.9, 1, 1, 1.9]);
  });
});
