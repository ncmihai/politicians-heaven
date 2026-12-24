import { describe, expect, it } from "vitest";
import { emptyItemBag } from "./items";
import { SYNERGIES, eligibleSynergies, hasSynergy } from "./synergies";

describe("synergies", () => {
  it("defines 9 unique Duo synergies and unlocks them only when both prerequisites reach Lv >= 2", () => {
    expect(SYNERGIES).toHaveLength(9);
    expect(new Set(SYNERGIES.map((s) => s.id)).size).toBe(9);

    const bag = emptyItemBag();
    bag.coruptia = 2;
    bag.plic = 1;
    expect(eligibleSynergies(bag, [])).toEqual([]);

    bag.plic = 2;
    expect(eligibleSynergies(bag, [])).toEqual(["mita_sistemica"]);
    expect(eligibleSynergies(bag, ["mita_sistemica"])).toEqual([]);
    expect(hasSynergy(["mita_sistemica"], "mita_sistemica")).toBe(true);
    expect(hasSynergy([], "mita_sistemica")).toBe(false);
  });
});
