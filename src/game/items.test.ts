import { describe, expect, it } from "vitest";
import { ITEMS, ITEM_MAP, computePlayerStats, emptyItemBag, rollUpgradeChoices } from "./items";
import { createRng } from "./prng";
import type { ItemId } from "./types";

describe("items", () => {
  it("defines 16 unique items (7 passives + 9 simultaneous weapons)", () => {
    expect(ITEMS).toHaveLength(16);
    const passives = ITEMS.filter((i) => i.category === "passive");
    const weapons = ITEMS.filter((i) => i.category === "weapon");
    expect(passives).toHaveLength(7);
    expect(weapons).toHaveLength(9);
    for (const item of ITEMS) {
      expect(ITEM_MAP[item.id]).toBe(item);
      expect(item.name.length).toBeGreaterThan(2);
      expect(item.description.length).toBeGreaterThan(5);
    }
  });

  it("computes exact base stats with zero stacks", () => {
    const stats = computePlayerStats(emptyItemBag(), 1);
    expect(stats.fireRate).toBeCloseTo(3.6, 4);
    expect(stats.primaryDamage).toBeCloseTo(18, 4);
    expect(stats.projectileCount).toBe(1);
    expect(stats.pierce).toBe(0);
    expect(stats.explosiveRadius).toBe(0);
    expect(stats.moveSpeed).toBeCloseTo(9.5, 4);
    expect(stats.dashCooldown).toBeCloseTo(1.65, 4);
    expect(stats.megaphoneCooldown).toBeCloseTo(6.5, 4);
    expect(stats.megaphoneRadius).toBeCloseTo(7.5, 4);
    expect(stats.megaphoneDamage).toBeCloseTo(45, 4);
    expect(stats.maxHp).toBe(100);
    expect(stats.hpRegen).toBeCloseTo(0.6, 4);
    expect(stats.magnetRadius).toBeCloseTo(4.5, 4);
    expect(stats.tornadoCount).toBe(0);
    expect(stats.bancomatInterval).toBe(0);
    expect(stats.fluturiInterval).toBe(0);
  });

  it("scales every item cleanly and respects hard caps at 15 stacks", () => {
    const bag = emptyItemBag();
    for (const item of ITEMS) bag[item.id] = 15;
    const stats = computePlayerStats(bag, 10);

    expect(stats.moveSpeed).toBeLessThanOrEqual(9.5 * 1.85 + 1e-6);
    expect(stats.dashCooldown).toBeGreaterThanOrEqual(0.85 - 1e-6);
    expect(stats.megaphoneCooldown).toBeGreaterThanOrEqual(2.2 - 1e-6);
    expect(stats.multishotTotalArcRad).toBeLessThanOrEqual((36 * Math.PI) / 180 + 1e-6);
    expect(stats.tornadoCount).toBe(4);
    expect(stats.bancomatInterval).toBeGreaterThanOrEqual(0.55 - 1e-6);
    expect(stats.fluturiInterval).toBeGreaterThanOrEqual(1.4 - 1e-6);
    expect(stats.plicInterval).toBeGreaterThanOrEqual(0.65 - 1e-6);
    expect(stats.ordonantaInterval).toBeGreaterThanOrEqual(0.95 - 1e-6);
    expect(stats.valizaCount).toBe(5);
    expect(stats.microfonInterval).toBeGreaterThanOrEqual(0.85 - 1e-6);
    expect(stats.sarmaInterval).toBeGreaterThanOrEqual(1.1 - 1e-6);
    expect(stats.coruptiaRadius).toBeLessThanOrEqual(6.8 + 1e-6);
    expect(stats.coruptiaRadius).toBeGreaterThan(3.6);
    expect(stats.explosiveRadius).toBeGreaterThan(2.4);
    expect(stats.pierce).toBe(15);
    expect(stats.maxHp).toBe(100 + 15 * 25);

    for (const value of Object.values(stats)) {
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it("rolls 3 distinct valid items every time", () => {
    const rng = createRng(999);
    const seen = new Set<ItemId>();
    for (let i = 0; i < 160; i++) {
      const choices = rollUpgradeChoices(rng);
      expect(choices).toHaveLength(3);
      expect(new Set(choices).size).toBe(3);
      for (const id of choices) {
        expect(ITEM_MAP[id]).toBeDefined();
        seen.add(id);
      }
    }
    expect(seen.size).toBe(16);
  });
});
