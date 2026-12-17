import { describe, expect, it } from "vitest";
import {
  ENEMY_ARCHETYPES,
  HANDCUFF_FUSE_DURATION,
  MAX_LIVE_ENEMIES,
  getCoopMultipliers,
  getDifficultyTier,
  getStageConfig,
  getStageMultipliers,
  isBossKind,
  pickEnemyKind,
  pickSpawnPosition,
} from "./director";
import { createRng } from "./prng";
import type { Collider } from "./types";

describe("director (Stage 3B+3C Journalists, Handcuffs & Bosses)", () => {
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
    expect(ENEMY_ARCHETYPES.iliescu.baseHp).toBe(2500);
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

  it("exposes isBossKind, 3-stage cycle config (mediaBoss/justiceBoss/iliescu), stage multipliers, and stage >= 2 unlock", () => {
    expect(isBossKind("mediaBoss")).toBe(true);
    expect(isBossKind("justiceBoss")).toBe(true);
    expect(isBossKind("iliescu")).toBe(true);
    expect(isBossKind("editor")).toBe(false);
    expect(isBossKind("reporter")).toBe(false);
    expect(isBossKind("handcuff")).toBe(false);
    expect(isBossKind("bear")).toBe(false);

    expect(getStageConfig(1)).toMatchObject({ stage: 1, name: "Piața de Aur", bossKind: "mediaBoss" });
    expect(getStageConfig(2)).toMatchObject({ stage: 2, name: "Gerul Reformei", bossKind: "justiceBoss" });
    expect(getStageConfig(3)).toMatchObject({ stage: 3, name: "Sanctuarul Etern", bossKind: "iliescu" });
    expect(getStageConfig(4).bossKind).toBe("mediaBoss");
    expect(getStageConfig(6).bossKind).toBe("iliescu");

    const m3 = getStageMultipliers(3);
    expect(m3.hpMult).toBeCloseTo(1.7, 4);
    expect(m3.spawnMult).toBeCloseTo(1.28, 4);
    expect(m3.dmgMult).toBeCloseTo(1.44, 4);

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
