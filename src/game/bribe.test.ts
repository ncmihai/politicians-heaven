import { describe, expect, it } from "vitest";
import { BRIBE_STEP, FLAGRANT_CUFFS, FLAGRANT_DISTANCE, bribePrice, bribeRisk, canBribe } from "./bribe";
import { idle, kinds } from "./fightKit";
import { emptyItemBag, handKey, rollChestChoices, rollUpgradeChoices } from "./items";
import { createRng } from "./prng";
import { bribe, chooseUpgrade, createRunState, stepSimulation } from "./simulation";
import type { ItemId, PlayerState, RunState, SimEvent, UpgradeChoice } from "./types";

const ids = (hand: readonly UpgradeChoice[] = []): string[] => hand.map((c) => ("itemId" in c ? c.itemId : c.kind));
const cards = (...items: ItemId[]): UpgradeChoice[] => items.map((itemId) => ({ kind: "item", itemId }));

/** A player with money, looking at a hand of upgrades. */
function atTheTable(solo = true, hand = cards("plic", "viteza", "sarma")): { state: RunState; p: PlayerState } {
  const state = createRunState("spaga", [{ id: "p1", name: "A" }], { pauseOnLevelUp: solo });
  const p = state.players.p1!;
  p.gold = 10_000;
  p.pendingLevelUps = [hand];
  if (solo) state.phase = "levelup";
  return { state, p };
}

/** Insists until somebody turns them in. */
function insist(state: RunState, p: PlayerState): SimEvent[] {
  for (let i = 0; i < 200; i++) {
    const events: SimEvent[] = [];
    p.gold = 1e6;
    bribe(state, "p1", events);
    if (p.caught) return events;
  }
  throw new Error("never caught");
}

describe("șpaga", () => {
  it("trades the cards on the table for others, and every one makes the next more expensive", () => {
    const { state, p } = atTheTable();
    const first = ids(p.pendingLevelUps[0]);
    const events: SimEvent[] = [];
    expect(bribe(state, "p1", events)).toBe(true);
    expect(p.gold).toBe(10_000 - BRIBE_STEP);
    expect(ids(p.pendingLevelUps[0])).toHaveLength(3);
    for (const id of ids(p.pendingLevelUps[0])) expect(first).not.toContain(id);
    expect(events).toContainEqual(expect.objectContaining({ kind: "sfx", sound: "cash" }));
    expect(state.phase).toBe("levelup");
    expect(bribePrice(p)).toBe(2 * BRIBE_STEP);
  });

  it("is safe once for every hand, and riskier each time they insist", () => {
    const { state, p } = atTheTable();
    p.pendingLevelUps.push(cards("fluturi", "cadenta", "pierce"));
    expect(bribeRisk(p)).toBe(0);
    bribe(state, "p1");
    expect(bribeRisk(p)).toBe(0.25);
    expect([1, 2, 3, 9].map((insisted) => bribeRisk({ insisted }))).toEqual([0.25, 0.5, 0.75, 0.75]);
    chooseUpgrade(state, "p1", 0);
    // The next hand is on the table: the price stays up, the risk starts over
    expect(bribeRisk(p)).toBe(0);
    expect(bribePrice(p)).toBe(2 * BRIBE_STEP);
  });

  it("ends in a flagrant: same cards, no gold, and the handcuffs on their way", () => {
    const { state, p } = atTheTable();
    bribe(state, "p1");
    const given = p.bribes;
    const events = insist(state, p);
    expect(p.gold).toBe(0);
    expect(p.bribes).toBeGreaterThanOrEqual(given);
    expect(events).toContainEqual(expect.objectContaining({ kind: "toast", playerId: "p1", message: expect.stringContaining("Flagrant") }));
    const cuffs = kinds(state, "handcuff");
    expect(cuffs).toHaveLength(FLAGRANT_CUFFS);
    for (const c of cuffs) expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeGreaterThanOrEqual(FLAGRANT_DISTANCE - 0.01);

    // Nobody takes their money for this hand any more, but the cards are still theirs to choose
    p.gold = 1e6;
    const hand = ids(p.pendingLevelUps[0]);
    expect(canBribe(p)).toBe(false);
    expect(bribe(state, "p1")).toBe(false);
    expect(ids(p.pendingLevelUps[0])).toEqual(hand);
    expect(chooseUpgrade(state, "p1", 1)).toBe(true);
    expect(p.caught).toBe(false);
    expect(p.gold).toBe(1e6);
  });

  it("catches about one in four of those who insist once", () => {
    const { state, p } = atTheTable();
    let caught = 0;
    for (let i = 0; i < 2000; i++) {
      Object.assign(p, { gold: 1e6, bribes: 0, insisted: 1, caught: false, pendingLevelUps: [cards("plic", "viteza", "sarma")] });
      state.enemies = [];
      bribe(state, "p1");
      if (p.caught) caught++;
    }
    expect(caught / 2000).toBeGreaterThan(0.21);
    expect(caught / 2000).toBeLessThan(0.29);
  });

  it("asks for enough gold, and only for upgrades", () => {
    const { state, p } = atTheTable();
    p.gold = BRIBE_STEP - 1;
    expect(bribe(state, "p1")).toBe(false);
    expect(p.gold).toBe(BRIBE_STEP - 1);
    p.gold = 5000;
    for (const hand of [
      [{ kind: "platform", platformId: "fugar" }],
      [{ kind: "law", lawId: "abuz" }],
      [{ kind: "metro", stop: "gara" }],
      [{ kind: "swap", from: "plic", to: "sarma" }, { kind: "keep" }],
      [{ kind: "reserve" }],
    ] as UpgradeChoice[][]) {
      p.pendingLevelUps = [hand];
      expect(bribe(state, "p1")).toBe(false);
    }
    p.pendingLevelUps = [];
    expect(bribe(state, "p1")).toBe(false);
    expect(p.gold).toBe(5000);
  });

  it("is not on offer when the same cards would come back", () => {
    const { p } = atTheTable();
    // Slots full, three things left to level: they are all on the table
    Object.assign(p.items, { plic: 5, sarma: 3, valiza: 4, cadenta: 5, megafon: 5, vitalitate: 4 });
    p.pendingLevelUps = [cards("sarma", "valiza", "vitalitate")];
    expect(canBribe(p)).toBe(false);
    p.items.plic = 4;
    expect(canBribe(p)).toBe(true);
  });

  it("deals chest cards for chest cards, and never takes an evolution away", () => {
    const { state, p } = atTheTable();
    p.pendingLevelUps = [rollChestChoices(createRng(5), p)];
    bribe(state, "p1");
    for (const c of p.pendingLevelUps[0]!) expect(c).toMatchObject({ kind: "item", levels: 2 });

    Object.assign(p.items, { ...emptyItemBag(), plic: 5, pierce: 1 });
    p.insisted = 0;
    p.pendingLevelUps = [rollUpgradeChoices(createRng(5), p)];
    expect(p.pendingLevelUps[0]![0]).toEqual({ kind: "evolve", itemId: "plic" });
    bribe(state, "p1");
    expect(p.pendingLevelUps[0]![0]).toEqual({ kind: "evolve", itemId: "plic" });
  });

  it("deals some of the old cards again only when there is not enough else", () => {
    const items = { ...emptyItemBag(), plic: 4, sarma: 3, valiza: 4, cadenta: 5, megafon: 5, vitalitate: 4 };
    for (let i = 0; i < 40; i++) {
      const hand = rollUpgradeChoices(createRng(i), { items }, cards("sarma", "valiza", "vitalitate"));
      expect(ids(hand)[0]).toBe("plic");
      expect(new Set(ids(hand)).size).toBe(3);
    }
  });

  it("works through the input while solo stands still and while co-op runs, only for the hand they saw", () => {
    for (const solo of [true, false]) {
      const { state, p } = atTheTable(solo);
      const seen = handKey(p.pendingLevelUps[0]!);
      const tap = { p1: idle(1, { bribeFor: seen }) };
      stepSimulation(state, tap, 1 / 60);
      expect(p.bribes).toBe(1);
      // A second tap arrives before they saw the new cards
      const now = ids(p.pendingLevelUps[0]);
      stepSimulation(state, tap, 1 / 60);
      expect(p.bribes).toBe(1);
      expect(ids(p.pendingLevelUps[0])).toEqual(now);
      expect(p.gold).toBe(10_000 - BRIBE_STEP);
    }
  });

  it("plays out the same way for the same seed", () => {
    const play = (): string => {
      const { state, p } = atTheTable();
      const dealt: string[] = [];
      for (let i = 0; i < 4; i++) {
        bribe(state, "p1");
        dealt.push(ids(p.pendingLevelUps[0]).join(" "), String(p.caught));
      }
      return dealt.join("|");
    };
    expect(play()).toBe(play());
  });
});
