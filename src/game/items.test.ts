import { describe, expect, it } from "vitest";
import { CHARACTERS } from "./characters";
import {
  ITEMS,
  ITEM_MAP,
  MAX_ITEM_LEVEL,
  MAX_PASSIVE_SLOTS,
  MAX_WEAPON_SLOTS,
  computePlayerStats,
  countOwned,
  describeLevel,
  emptyItemBag,
  isChoiceEligible,
  isItemEligible,
  rollSingleChoice,
  rollUpgradeChoices,
} from "./items";
import { createRng } from "./prng";
import type { ItemId } from "./types";

describe("items", () => {
  it("defines 16 unique items (7 passives + 9 simultaneous weapons) and slot/level constants", () => {
    expect(ITEMS).toHaveLength(16);
    expect(MAX_WEAPON_SLOTS).toBe(4);
    expect(MAX_PASSIVE_SLOTS).toBe(4);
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
    expect(soso.moveSpeed).toBeCloseTo(9.0, 4);
    expect(soso.dashCooldown).toBeCloseTo(1.65, 4);
    expect(soso.specialCooldown).toBeCloseTo(6.5, 4);
    expect(soso.specialRadius).toBeCloseTo(7.8, 4);
    expect(soso.specialDamage).toBeCloseTo(44, 4);

    const base = computePlayerStats(emptyItemBag(), 1, "basescu");
    expect(base.primaryDamage).toBeCloseTo(30 * 1.15, 4);
    expect(base.pierce).toBe(1);
    expect(base.maxHp).toBe(90);
    expect(base.moveSpeed).toBeCloseTo(10.0, 4);
  });

  it("applies Lv 1–5 passive milestones and reachable Lv 5 cooldown jumps", () => {
    const base = computePlayerStats(emptyItemBag(), 1, "sosoaca");

    const pierce5 = emptyItemBag();
    pierce5.pierce = 5;
    const sp5 = computePlayerStats(pierce5, 1, "sosoaca");
    expect(sp5.pierce).toBe(6);
    expect(sp5.primaryDamage / base.primaryDamage).toBeCloseTo(2.0, 4);

    const mega4 = emptyItemBag();
    mega4.megafon = 4;
    expect(computePlayerStats(mega4, 1, "sosoaca").specialCooldown).toBeCloseTo(CHARACTERS.sosoaca.special.cooldown * 0.6, 4);
    const mega5 = emptyItemBag();
    mega5.megafon = 5;
    expect(computePlayerStats(mega5, 1, "sosoaca").specialCooldown).toBeCloseTo(CHARACTERS.sosoaca.special.cooldown * 0.42, 4);

    const vit4 = emptyItemBag();
    vit4.viteza = 4;
    expect(computePlayerStats(vit4, 1, "sosoaca").dashCooldown).toBeCloseTo(1.65 * 0.68, 4);
    const vit5 = emptyItemBag();
    vit5.viteza = 5;
    expect(computePlayerStats(vit5, 1, "sosoaca").dashCooldown).toBeCloseTo(0.85, 4);

    const multi5 = emptyItemBag();
    multi5.multishot = 5;
    const sm5 = computePlayerStats(multi5, 1, "sosoaca");
    expect(sm5.projectileCount).toBe(7);
    expect(sm5.multishotTotalArcRad).toBeLessThanOrEqual((38 * Math.PI) / 180 + 1e-6);

    const hp5 = emptyItemBag();
    hp5.vitalitate = 5;
    expect(computePlayerStats(hp5, 1, "sosoaca").maxHp).toBe(130 + 25 * 5 + 40);
  });

  it("matches weapon count/capstone curves across Lv 0–5 and clamps levels above 5", () => {
    const counts = (id: ItemId, pick: (s: ReturnType<typeof computePlayerStats>) => number) =>
      [0, 1, 2, 3, 4, 5].map((lv) => {
        const b = emptyItemBag();
        b[id] = lv;
        return pick(computePlayerStats(b, 1));
      });

    expect(counts("valiza", (s) => s.valizaCount)).toEqual([0, 2, 3, 4, 4, 5]);
    expect(counts("tornada", (s) => s.tornadoCount)).toEqual([0, 1, 2, 3, 4, 4]);
    expect(counts("bancomat", (s) => s.bancomatCount)).toEqual([0, 1, 1, 2, 2, 4]);
    expect(counts("fluturi", (s) => s.fluturiCount)).toEqual([0, 3, 4, 5, 6, 8]);
    expect(counts("plic", (s) => s.plicCount)).toEqual([0, 1, 1, 2, 2, 3]);
    expect(counts("sarma", (s) => s.sarmaCount)).toEqual([0, 1, 1, 2, 2, 3]);

    const b5 = emptyItemBag();
    const b15 = emptyItemBag();
    for (const item of ITEMS) {
      b5[item.id] = 5;
      b15[item.id] = 15;
    }
    const s5 = computePlayerStats(b5, 8);
    const s15 = computePlayerStats(b15, 8);
    expect(s5).toEqual(s15);
    expect(s5.coruptiaRadius).toBeCloseTo(6.8, 4);
    expect(s5.coruptiaInterval).toBeCloseTo(0.24, 4);
    expect(s5.coruptiaKnockback).toBeCloseTo(7.2, 4);
    expect(s5.sarmaRadius).toBeCloseTo(5.2, 4);
    expect(s5.microfonStun).toBeCloseTo(0.75, 4);
    expect(s5.tornadoRadius).toBeCloseTo(2.5, 4);
  });

  it("enforces 4 weapon / 4 passive slot caps and Lv 5 eligibility", () => {
    const bag = emptyItemBag();
    bag.plic = 1;
    bag.valiza = 4;
    bag.sarma = 5;
    bag.coruptia = 2;
    expect(countOwned(bag, "weapon")).toBe(4);
    expect(isItemEligible(bag, "bancomat")).toBe(false);
    expect(isItemEligible(bag, "sarma")).toBe(false);
    expect(isItemEligible(bag, "valiza")).toBe(true);

    bag.cadenta = 1;
    bag.pierce = 1;
    bag.viteza = 1;
    bag.vitalitate = 1;
    expect(countOwned(bag, "passive")).toBe(4);
    expect(isItemEligible(bag, "explosive")).toBe(false);
    expect(isItemEligible(bag, "cadenta")).toBe(true);
  });

  it("provides clean Romanian level descriptions with Lv 3 and Lv 5 milestones", () => {
    const cedilla = /[\u015f\u0163\u015e\u0162]/;
    for (const item of ITEMS) {
      for (let lv = 1; lv <= 5; lv++) {
        const d = describeLevel(item.id, lv);
        expect(d.summary.length).toBeGreaterThan(5);
        expect(cedilla.test(d.summary)).toBe(false);
        if (lv === 3 || lv === 5) {
          expect(d.milestone).toBeDefined();
          expect(cedilla.test(d.milestone!)).toBe(false);
        } else {
          expect(d.milestone).toBeUndefined();
        }
      }
    }
  });

  it("rolls weighted distinct eligible choices, caps at 1 Duo, and returns reserve when fully maxed", () => {
    const rng = createRng(999);
    const bag = emptyItemBag();
    bag.coruptia = 2;
    bag.plic = 2;
    bag.valiza = 2;
    bag.bancomat = 2; // 4 weapon slots full, 2 synergies eligible!
    const player = { items: bag, synergies: [] as const };
    let sawDuo = false;
    for (let i = 0; i < 80; i++) {
      const choices = rollUpgradeChoices(rng, player);
      expect(choices.length).toBeGreaterThanOrEqual(1);
      expect(choices.length).toBeLessThanOrEqual(3);
      const duos = choices.filter((c) => c.kind === "synergy");
      expect(duos.length).toBeLessThanOrEqual(1);
      if (duos.length === 1) sawDuo = true;
      for (const c of choices) {
        expect(isChoiceEligible(player, c)).toBe(true);
        if (c.kind === "item" && ITEM_MAP[c.itemId].category === "weapon") {
          expect(bag[c.itemId]).toBeGreaterThan(0);
        }
      }
    }
    expect(sawDuo).toBe(true);

    // Fully maxed player -> single reserve card
    const maxed = emptyItemBag();
    maxed.coruptia = 5;
    maxed.plic = 5;
    maxed.valiza = 5;
    maxed.bancomat = 5;
    maxed.cadenta = 5;
    maxed.pierce = 5;
    maxed.viteza = 5;
    maxed.vitalitate = 5;
    const maxedPlayer = { items: maxed, synergies: ["mita_sistemica", "cont_offshore", "scutul_privilegiatilor"] as const };
    expect(rollUpgradeChoices(rng, maxedPlayer)).toEqual([{ kind: "reserve" }]);
    expect(rollSingleChoice(rng, maxedPlayer)).toEqual({ kind: "reserve" });
  });
});
