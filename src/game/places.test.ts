import { describe, expect, it } from "vitest";
import { METRO, PLACES, RAIL } from "./city";
import { MAX_ITEM_LEVEL, isChoiceEligible } from "./items";
import { LAW_FREE_HIT_SEC } from "./laws";
import { GRILL_SEC, LAW_SEC, METRO_WAIT_SEC, TICKET, TRAIN_WARN_SEC, boxSpot, placePrompt, swapOffers } from "./places";
import { chestCostForPlayer, chooseUpgrade, createRunState, stepSimulation } from "./simulation";
import type { PlayerInput, PlayerState, RunState, SimEvent } from "./types";

const idle = (seq: number, overrides: Partial<PlayerInput> = {}): PlayerInput => ({ seq, moveX: 0, moveZ: 0, aimX: 1e4, aimZ: 0, fire: false, megaphone: false, dash: false, interact: false, ...overrides });

function at(spot: { x: number; z: number }, players = 1): { state: RunState; p1: PlayerState; run: (seconds: number, input?: Partial<PlayerInput>) => SimEvent[]; press: () => SimEvent[] } {
  const ids = Array.from({ length: players }, (_, i) => `p${i + 1}`);
  const state = createRunState("locuri", ids.map((id) => ({ id, name: id })), { pauseOnLevelUp: false });
  state.nextEliteAtSec = state.nextNewsAtSec = state.places.nextTrainAt = Infinity;
  for (const id of ids) Object.assign(state.players[id]!, { x: spot.x, z: spot.z });
  const step = (input: Partial<PlayerInput> = {}): SimEvent[] => {
    state.spawnAccumulator = -1e9;
    return stepSimulation(state, Object.fromEntries(ids.map((id) => [id, idle(state.tick + 1, id === "p1" ? input : {})])), 1 / 60);
  };
  const run = (seconds: number, input: Partial<PlayerInput> = {}): SimEvent[] => {
    const events: SimEvent[] = [];
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) events.push(...step(input));
    return events;
  };
  return { state, p1: state.players.p1!, run, press: () => [...step(), ...step({ interact: true }), ...step()] };
}

const said = (events: SimEvent[], text: string): boolean => events.some((e) => e.kind === "toast" && e.message.includes(text));

describe("Palatul Victoria", () => {
  it("lets whoever holds the square sign one of three laws, once", () => {
    const { state, p1, run } = at(PLACES.ordonanta);
    run(LAW_SEC / 2);
    expect(p1.pendingLevelUps).toHaveLength(0);
    // Leaving the square starts it over
    p1.x += 20;
    run(0.1);
    expect(p1.hold).toBe(0);
    p1.x -= 20;
    run(LAW_SEC + 0.1);
    expect(p1.pendingLevelUps[0]!.map((c) => c.kind)).toEqual(["law", "law", "law"]);
    chooseUpgrade(state, "p1", 0);
    expect(p1.law).not.toBeNull();
    run(LAW_SEC + 0.1);
    expect(p1.pendingLevelUps).toHaveLength(0);
  });

  it("makes the laws count", () => {
    const { state, p1, run } = at({ x: 0, z: 0 });
    const cost = chestCostForPlayer(p1, []);
    p1.law = "plafon";
    expect(chestCostForPlayer(p1, [])).toBeLessThan(cost * 0.7);

    p1.law = "abuz";
    p1.invulnTimer = 0;
    const flash = (): void => void state.fireballs.push({ id: state.nextEntityId++, kind: "news", by: "cameraman", startX: p1.x, startZ: p1.z, targetX: p1.x, targetZ: p1.z, radius: 2, damage: 10, elapsed: 0, telegraphDuration: 0.01, flightDuration: 0, fromBoss: false });
    const full = p1.hp;
    flash();
    run(0.1);
    expect(p1.hp).toBe(full);
    p1.invulnTimer = 0;
    flash();
    run(0.1);
    expect(p1.hp).toBeLessThan(full);
    run(LAW_FREE_HIT_SEC);
    p1.hp = full;
    p1.invulnTimer = 0;
    flash();
    run(0.1);
    expect(p1.hp).toBe(full);
  });
});

describe("Obor and Cotroceni", () => {
  it("swaps a weapon for another of the same level, and the Duo goes with it", () => {
    const { state, p1, press } = at(PLACES.obor);
    expect(said(press(), "N-ai încă o armă")).toBe(true);
    Object.assign(p1.items, { valiza: 3, bancomat: 2 });
    p1.synergies = ["cont_offshore"];
    press();
    const offer = p1.pendingLevelUps[0]!;
    expect(offer.map((c) => c.kind)).toEqual(["swap", "swap", "keep"]);
    const swap = offer[0]!;
    if (swap.kind !== "swap") throw new Error("not a swap");
    const level = p1.items[swap.from];
    chooseUpgrade(state, "p1", 0);
    expect(p1.items[swap.from]).toBe(0);
    expect(p1.items[swap.to]).toBe(level);
    expect(p1.synergies).not.toContain("cont_offshore");
    expect(press().some((e) => e.kind === "toast")).toBe(false); // only once
  });

  it("takes away what circled around the old weapon", () => {
    const { state, p1, run, press } = at(PLACES.obor);
    p1.items.valiza = 3;
    run(0.2);
    expect(state.briefcases.length).toBeGreaterThan(0);
    press();
    chooseUpgrade(state, "p1", 0);
    run(0.2);
    expect(p1.items.valiza).toBe(0);
    expect(state.briefcases).toHaveLength(0);
  });

  it("offers nothing to somebody without weapons and never an evolved one", () => {
    const { p1 } = at({ x: 0, z: 0 });
    expect(swapOffers(p1, Math.random)).toEqual([]);
    p1.items.valiza = 6;
    expect(swapOffers(p1, Math.random)).toEqual([]);
    // Nor one that evolved while the offer was on the table
    expect(isChoiceEligible(p1, { kind: "swap", from: "valiza", to: "tornada" })).toBe(false);
  });

  it("pardons one death", () => {
    const { state, p1, run, press } = at(PLACES.cotroceni);
    press();
    expect(p1.pardon).toBe(true);
    p1.hp = 1;
    p1.invulnTimer = 0;
    state.fireballs.push({ id: 9e5, kind: "news", by: "cameraman", startX: p1.x, startZ: p1.z, targetX: p1.x, targetZ: p1.z, radius: 2, damage: 90, elapsed: 0, telegraphDuration: 0.01, flightDuration: 0, fromBoss: false });
    expect(said(run(0.1), "GRAȚIAT")).toBe(true);
    expect(p1.status).toBe("alive");
    expect(p1.hp).toBeGreaterThan(p1.maxHp * 0.4);
    expect(p1.pardon).toBe(false);
  });
});

describe("cards waiting in co-op", () => {
  it("are brought up to date whatever was picked before them", () => {
    const { state, p1 } = at({ x: 0, z: 0 }, 2);
    p1.items.vitalitate = MAX_ITEM_LEVEL;
    const dead = { kind: "item", itemId: "vitalitate" } as const;
    p1.pendingLevelUps = [[{ kind: "law", lawId: "plafon" }], [dead, dead, dead]];
    chooseUpgrade(state, "p1", 0);
    expect(p1.pendingLevelUps).toHaveLength(1);
    for (const card of p1.pendingLevelUps[0]!) expect(isChoiceEligible(p1, card)).toBe(true);
  });
});

describe("Parcul Carol", () => {
  it("feeds everyone at the tables, and the smell brings the horde", () => {
    const { state, p1, run, press } = at(PLACES.carol, 2);
    const p2 = state.players.p2!;
    p1.hp = 10;
    p2.hp = 10;
    p2.x += 30;
    press();
    expect(state.enemies.length).toBeGreaterThan(3);
    state.enemies = [];
    run(GRILL_SEC + 0.1);
    expect(p1.hp).toBe(p1.maxHp);
    expect(p2.hp).toBeLessThan(30);
    p1.hp = 10;
    press();
    run(GRILL_SEC + 0.1);
    expect(p1.hp).toBeLessThan(40); // one barbecue a cycle
  });
});

describe("alba-neagra", () => {
  function play(pickRight: boolean): { events: SimEvent[]; p1: PlayerState; paid: number } {
    const { state, p1, run, press } = at({ x: PLACES.alba.x, z: PLACES.alba.z + 1.5 });
    p1.gold = 200;
    press();
    const paid = 200 - p1.gold;
    const game = (): NonNullable<RunState["places"]["shells"]> => state.places.shells!;
    expect(game().phase).toBe("show");
    for (let i = 0; i < 900 && game().phase !== "pick"; i++) run(1 / 60);
    // Whatever was moved around, the prize is still in one box
    expect([...game().order].sort()).toEqual([0, 1, 2]);
    const right = game().order.indexOf(game().prize);
    p1.x = boxSpot(pickRight ? right : (right + 1) % 3).x;
    return { events: press(), p1, paid };
  }

  it("pays like a chest when you followed the box, for half the price", () => {
    const { events, p1, paid } = play(true);
    expect(paid).toBe(35);
    expect(said(events, "Ai nimerit")).toBe(true);
    expect(p1.pendingLevelUps[0]!.some((c) => c.kind === "item" && c.levels === 2)).toBe(true);
  });

  it("gives you a brick when you did not", () => {
    const { events, p1 } = play(false);
    expect(said(events, "cărămidă")).toBe(true);
    expect(p1.pendingLevelUps).toHaveLength(0);
  });
});

describe("the metro", () => {
  it("takes everyone on the platform to the stop chosen, but does not wait", () => {
    const stop = METRO[0]!;
    const { state, p1, run, press } = at(stop, 2);
    p1.gold = 20;
    press();
    const offer = p1.pendingLevelUps[0]!;
    expect(offer).toHaveLength(3);
    const to = offer[0]!;
    if (to.kind !== "metro") throw new Error("not a ticket");
    chooseUpgrade(state, "p1", 0);
    expect(p1.gold).toBe(20 - TICKET);
    expect(placePrompt(state, p1, 70)).toContain("Metroul vine");
    run(METRO_WAIT_SEC + 0.1);
    const there = METRO.find((m) => m.id === to.stop)!;
    for (const p of [p1, state.players.p2!]) expect(Math.hypot(p.x - there.x, p.z - there.z)).toBeLessThan(8);

    press();
    chooseUpgrade(state, "p1", 0);
    p1.x += 20;
    expect(said(run(0.1), "Ai pierdut metroul")).toBe(true);
    expect(p1.ride).toBeNull();

    // One map at a time, and none once you have left the platform
    p1.x -= 20;
    press();
    press();
    expect(p1.pendingLevelUps).toHaveLength(1);
    p1.x += 20;
    run(0.1);
    expect(p1.pendingLevelUps).toHaveLength(0);

    // A click meant for the map must not land on the cards that were waiting under it
    p1.pendingLevelUps = [[{ kind: "item", itemId: "vitalitate" }]];
    run(1 / 60, { pickCardIndex: 0, pickCardKind: "metro" });
    expect(p1.pendingLevelUps).toHaveLength(1);
    run(1 / 60, { pickCardIndex: 0, pickCardKind: "item" });
    expect(p1.pendingLevelUps).toHaveLength(0);
  });
});

describe("the late train", () => {
  it("warns, then runs over whatever is on the rails, once", () => {
    const { state, p1, run } = at({ x: RAIL.x + 6, z: 20 });
    state.places.nextTrainAt = 0;
    const warning = run(0.1);
    expect(warning.some((e) => e.kind === "sfx" && e.sound === "horn")).toBe(true);
    for (let i = 0; i < 900 && state.enemies.length === 0; i++) {
      state.spawnAccumulator = 1;
      stepSimulation(state, { p1: idle(state.tick + 1) }, 1 / 60);
    }
    const template = state.enemies[0]!;
    const mk = (id: number, x: number): typeof template => ({ ...structuredClone(template), id, x, z: 26, hp: 60, maxHp: 60, speed: 0, stunTimer: 99 });
    state.enemies = [mk(1, RAIL.x), mk(2, RAIL.x + 12)];
    state.places.train = null;
    state.places.nextTrainAt = 0;
    p1.x = RAIL.x;
    p1.invulnTimer = 0;
    const hp = p1.hp;
    run(TRAIN_WARN_SEC - 0.2);
    expect(p1.hp).toBe(hp);
    run(4);
    expect(state.enemies.map((e) => e.id)).toEqual([2]);
    expect(p1.hp).toBeLessThan(hp);
    expect(p1.hurtBy).toBe("train");
    expect(Math.abs(p1.x - RAIL.x)).toBeGreaterThan(2);
    run(4);
    expect(state.places.train).toBeNull();
  });
});
