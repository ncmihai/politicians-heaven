import { describe, expect, it } from "vitest";
import {
  canEvolve,
  computePlayerStats,
  countOwned,
  describeLevel,
  emptyItemBag,
  EVOLUTIONS,
  EVOLVED_LEVEL,
  isChoiceEligible,
  isItemEligible,
  ITEM_MAP,
  ITEMS,
  levelAfterPick,
  MAX_ITEM_LEVEL,
  MAX_PASSIVE_SLOTS,
  MAX_WEAPON_SLOTS,
  rollChestChoices,
  rollUpgradeChoices,
} from "./items";
import { createRng } from "./prng";
import type { ItemId } from "./types";

describe("items", () => {
  it("defines 16 unique items (7 passives + 9 simultaneous weapons) and slot/level constants", () => {
    expect(ITEMS).toHaveLength(16);
    expect(MAX_WEAPON_SLOTS).toBe(3);
    expect(MAX_PASSIVE_SLOTS).toBe(3);
    expect(MAX_ITEM_LEVEL).toBe(5);
    expect(ITEMS.filter((i) => i.category === "passive")).toHaveLength(7);
    expect(ITEMS.filter((i) => i.category === "weapon")).toHaveLength(9);
    for (const item of ITEMS) {
      expect(ITEM_MAP[item.id]).toBe(item);
    }
  });

  it("computes character-aware base stats with zero stacks", () => {
    const soso = computePlayerStats(emptyItemBag(), 1);
    expect(soso.primaryRate).toBeCloseTo(3.0, 4);
    expect(soso.primaryDamage).toBeCloseTo(17, 4);
    expect(soso.maxHp).toBe(130);
    expect(soso.moveSpeed).toBeCloseTo(10.0, 4);
    expect(soso.dashCooldown).toBeCloseTo(1.65, 4);
    expect(soso.specialCooldown).toBeCloseTo(6.5, 4);
    expect(soso.specialRadius).toBeCloseTo(7.8, 4);
    expect(soso.specialDamage).toBeCloseTo(44, 4);

    const base = computePlayerStats(emptyItemBag(), 1, "basescu");
    expect(base.primaryDamage).toBeCloseTo(30 * 1.15, 4);
    expect(base.pierce).toBe(1);
    expect(base.maxHp).toBe(120);
    expect(base.moveSpeed).toBeCloseTo(11.0, 4);
  });

  /** One bag holding every weapon at Lv 5, plus the given passives. */
  const arsenal = (passives: Partial<Record<ItemId, number>> = {}) => {
    const bag = emptyItemBag();
    for (const item of ITEMS) if (item.category === "weapon") bag[item.id] = 5;
    return computePlayerStats({ ...bag, ...passives }, 1);
  };

  it("makes every passive work on the whole arsenal, not just on the primary shot", () => {
    const base = arsenal();

    const fast = arsenal({ cadenta: 5 });
    expect(fast.primaryRate / base.primaryRate).toBeCloseTo(1.6, 4);
    for (const k of ["bancomatInterval", "fluturiInterval", "plicInterval", "ordonantaInterval", "microfonInterval", "sarmaInterval", "coruptiaInterval", "tornadoTick", "valizaHitEvery"] as const) {
      expect(base[k] / fast[k], k).toBeCloseTo(1.6, 4);
    }

    const many = arsenal({ multishot: 5 });
    expect(many.projectileCount).toBe(4);
    expect(many.multishotTotalArcRad).toBeLessThanOrEqual((38 * Math.PI) / 180 + 1e-6);
    for (const k of ["bancomatCount", "fluturiCount", "plicCount", "ordonantaCount", "valizaCount", "tornadoCount", "microfonTargets", "sarmaCount", "coruptiaDamage"] as const) {
      expect(many[k], k).toBeGreaterThan(base[k]);
    }

    const sharp = arsenal({ pierce: 5 });
    expect(sharp.pierce).toBe(base.pierce + 3);
    expect(sharp.homingPierce).toBeGreaterThan(base.homingPierce);
    for (const k of ["primaryDamage", "bancomatDamage", "tornadoDamage", "fluturiDamage", "plicDamage", "ordonantaDamage", "valizaDamage", "microfonDamage", "sarmaDamage", "coruptiaDamage"] as const) {
      expect(sharp[k] / base[k], k).toBeCloseTo(1.25, 4);
    }

    const wide = arsenal({ megafon: 5 });
    expect(wide.areaMult).toBeCloseTo(1.35, 4);
    for (const k of ["tornadoRadius", "sarmaRadius", "coruptiaRadius", "explodeRadius"] as const) {
      expect(wide[k] / base[k], k).toBeCloseTo(1.35, 4);
    }
    expect(wide.specialCooldown).toBeLessThan(base.specialCooldown * 0.7);

    expect(base.explodeEvery).toBe(0);
    expect(arsenal({ explosive: 1 }).explodeEvery).toBeGreaterThan(arsenal({ explosive: 5 }).explodeEvery);

    const quick = arsenal({ viteza: 5 });
    expect(quick.moveSpeed / base.moveSpeed).toBeCloseTo(1.4, 4);
    expect(quick.dashCooldown).toBeCloseTo(0.99, 4);
    expect(quick.tornadoSpinSpeed).toBeGreaterThan(base.tornadoSpinSpeed);

    expect(arsenal({ vitalitate: 4 }).immunity).toBe(false);
    expect(arsenal({ vitalitate: 5 })).toMatchObject({ immunity: true, maxHp: 130 + 22 * 5 + 30 });
  });

  it("matches weapon count/capstone curves across Lv 0–5 and evolved, and clamps levels above that", () => {
    const counts = (id: ItemId, pick: (s: ReturnType<typeof computePlayerStats>) => number) =>
      [0, 1, 2, 3, 4, 5, 6].map((lv) => {
        const b = emptyItemBag();
        b[id] = lv;
        return pick(computePlayerStats(b, 1));
      });

    expect(counts("valiza", (s) => s.valizaCount)).toEqual([0, 2, 3, 4, 4, 5, 8]);
    expect(counts("tornada", (s) => s.tornadoCount)).toEqual([0, 1, 2, 3, 4, 4, 6]);
    expect(counts("bancomat", (s) => s.bancomatCount)).toEqual([0, 1, 1, 2, 2, 4, 8]);
    expect(counts("fluturi", (s) => s.fluturiCount)).toEqual([0, 3, 4, 5, 6, 8, 16]);
    expect(counts("plic", (s) => s.plicCount)).toEqual([0, 1, 1, 2, 2, 3, 4]);
    expect(counts("sarma", (s) => s.sarmaCount)).toEqual([0, 1, 1, 2, 2, 3, 4]);

    const b6 = emptyItemBag();
    const b15 = emptyItemBag();
    for (const item of ITEMS) {
      b6[item.id] = 6;
      b15[item.id] = 15;
    }
    expect(computePlayerStats(b6, 8)).toEqual(computePlayerStats(b15, 8));
  });

  it("enforces 3 weapon / 3 passive slot caps and Lv 5 eligibility", () => {
    const bag = emptyItemBag();
    bag.plic = 1;
    bag.valiza = 4;
    bag.sarma = 5;
    expect(countOwned(bag, "weapon")).toBe(3);
    expect(isItemEligible(bag, "bancomat")).toBe(false);
    expect(isItemEligible(bag, "sarma")).toBe(false);
    expect(isItemEligible(bag, "valiza")).toBe(true);

    bag.cadenta = 1;
    bag.pierce = 1;
    bag.viteza = 1;
    expect(countOwned(bag, "passive")).toBe(3);
    expect(isItemEligible(bag, "explosive")).toBe(false);
    expect(isItemEligible(bag, "cadenta")).toBe(true);
  });

  it("provides clean Romanian level descriptions with a Lv 5 milestone", () => {
    const cedilla = /[\u015f\u0163\u015e\u0162]/;
    for (const item of ITEMS) {
      for (let lv = 1; lv <= 5; lv++) {
        const d = describeLevel(item.id, lv);
        expect(d.summary.length).toBeGreaterThan(5);
        expect(cedilla.test(d.summary)).toBe(false);
        if (lv === 5) {
          expect(d.milestone).toBeDefined();
          expect(cedilla.test(d.milestone!)).toBe(false);
        } else if (d.milestone) {
          expect(lv).toBe(3);
        }
      }
    }
  });

  it("rolls weighted distinct eligible choices and returns reserve when fully maxed", () => {
    const rng = createRng(999);
    const bag = emptyItemBag();
    bag.coruptia = 2;
    bag.plic = 2;
    bag.valiza = 2;
    const player = { items: bag };
    for (let i = 0; i < 80; i++) {
      const choices = rollUpgradeChoices(rng, player);
      expect(choices).toHaveLength(3);
      expect(new Set(choices.map((c) => (c.kind === "item" ? c.itemId : c.kind))).size).toBe(3);
      for (const c of choices) {
        expect(isChoiceEligible(player, c)).toBe(true);
        if (c.kind === "item" && ITEM_MAP[c.itemId].category === "weapon") {
          expect(bag[c.itemId]).toBeGreaterThan(0);
        }
      }
    }

    // Fully maxed player whose passives match no evolution -> single reserve card
    const maxed = emptyItemBag();
    for (const id of ["coruptia", "plic", "valiza", "cadenta", "multishot", "megafon"] as const) maxed[id] = 5;
    const full = { items: maxed };
    expect(rollUpgradeChoices(rng, full)).toEqual([{ kind: "reserve" }]);
    expect(rollChestChoices(rng, full)).toEqual([{ kind: "reserve" }]);
  });

  it("offers an evolution first once the weapon is Lv 5 and its paired passive is owned", () => {
    const rng = createRng(7);
    const items = emptyItemBag();
    items.plic = 5;
    expect(canEvolve(items, "plic")).toBe(false);
    items.pierce = 1;
    expect(canEvolve(items, "plic")).toBe(true);
    for (let i = 0; i < 20; i++) expect(rollUpgradeChoices(rng, { items })[0]).toEqual({ kind: "evolve", itemId: "plic" });

    const before = computePlayerStats(items, 1);
    items.plic = levelAfterPick(items, { kind: "evolve", itemId: "plic" });
    expect(items.plic).toBe(EVOLVED_LEVEL);
    const after = computePlayerStats(items, 1);
    expect(after.plicCount).toBe(4);
    expect(after.plicDamage).toBeCloseTo(before.plicDamage * 1.6, 4);
    expect(canEvolve(items, "plic")).toBe(false);
    expect(describeLevel("plic", EVOLVED_LEVEL).milestone).toContain("Dosarul Penal");
    // Every weapon has an evolution, and it always asks for a passive
    for (const item of ITEMS) {
      const evo = EVOLUTIONS[item.id];
      if (item.category === "weapon") expect(ITEM_MAP[evo!.needs].category).toBe("passive");
      else expect(evo).toBeUndefined();
    }
  });

  it("makes chest cards worth 2 levels without passing Lv 5", () => {
    const items = emptyItemBag();
    items.viteza = 4;
    const cards = rollChestChoices(createRng(3), { items });
    for (const c of cards) expect(c).toMatchObject({ kind: "item", levels: 2 });
    expect(levelAfterPick(items, { kind: "item", itemId: "cadenta", levels: 2 })).toBe(2);
    expect(levelAfterPick(items, { kind: "item", itemId: "viteza", levels: 2 })).toBe(5);
  });
});
