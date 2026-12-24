import { describe, expect, it } from "vitest";
import { FAKE_ACCOUNTS, REWIND_SEC, clocksFor } from "./bosses";
import { STATIONS } from "./city";
import { fight, hit, idle, kinds } from "./fightKit";
import { stepSimulation } from "./simulation";
import type { EnemyState, RunState } from "./types";

describe("a boss left behind", () => {
  it("comes back to whoever ran away from him, even from behind the Parliament", () => {
    for (const kind of ["iliescu", "mediaBoss"] as const) {
      const { state, p1, boss, run } = fight(kind);
      // Against the west wall of the palace, where he once stood for good, while the player waits at the ballot box
      Object.assign(boss, { x: 79.7, z: 175, bossPhaseTimer: 1e6 });
      Object.assign(p1, { x: STATIONS.parlament.x + 3, z: STATIONS.parlament.z });
      run(8);
      expect(Math.hypot(boss.x - p1.x, boss.z - p1.z), kind).toBeLessThan(30);
      expect(state.enemies).toContain(boss);
    }
  });

  it("stays with his clocks while they are ticking", () => {
    const { state, p1, boss, run } = fight("iliescu");
    boss.hp = (boss.maxHp * 2) / 3 + 1;
    hit(state, p1, boss);
    run(0.5);
    expect(state.teleporter.clockTimer).toBeGreaterThan(5);
    Object.assign(p1, { x: STATIONS.parlament.x + 90, z: STATIONS.parlament.z });
    const at = { x: boss.x, z: boss.z };
    run(1);
    expect(Math.hypot(boss.x - at.x, boss.z - at.z)).toBeLessThan(12);
  });
});

describe("Ion Iliescu", () => {
  it("holds a term for each third of his health, however hard he is hit", () => {
    const { state, p1, boss } = fight("iliescu");
    boss.hp = 1;
    hit(state, p1, boss);
    expect(boss.bossPhase).toBe(2);
    expect(boss.hp).toBe(Math.round((boss.maxHp * 2) / 3));
    expect(kinds(state, "clock")).toHaveLength(clocksFor(1));
    expect(state.teleporter.clockTimer).toBeCloseTo(REWIND_SEC, 1);
    expect(state.teleporter.bossDefeated).toBe(false);

    // Above the ballot box and out of reach while he turns back time
    expect([boss.x, boss.z]).toEqual([state.teleporter.x, state.teleporter.z]);
    const before = boss.hp;
    p1.coruptiaCooldown = 0;
    p1.x = boss.x + 2;
    stepSimulation(state, { p1: idle(9) }, 1 / 60);
    expect(boss.hp).toBe(before);
  });

  it("gets a share of a term back for every clock still ticking", () => {
    const { state, p1, boss, run } = fight("iliescu");
    boss.hp = 1;
    hit(state, p1, boss);
    const start = boss.hp;
    kinds(state, "clock")[0]!.hp = 0; // one of the three is smashed
    run(REWIND_SEC + 0.1);
    expect(state.teleporter.clockTimer).toBe(0);
    expect(kinds(state, "clock")).toHaveLength(0);
    expect(boss.hp - start).toBe(Math.round((boss.maxHp / 3) * (2 / 3)));
    expect(boss.phaseTransitionTimer).toBe(0);
  });

  it("gets nothing back and loses three seconds when all the clocks are smashed", () => {
    const { state, p1, boss, run } = fight("iliescu");
    boss.hp = 1;
    hit(state, p1, boss);
    const start = boss.hp;
    run(2);
    for (const c of kinds(state, "clock")) {
      c.hp = 1;
      hit(state, p1, c);
      expect(c.hp).toBeLessThanOrEqual(0);
    }
    run(1 / 60);
    expect(state.teleporter.clockTimer).toBe(0);
    expect(boss.hp).toBe(start);
    expect(boss.stunTimer).toBeGreaterThan(2.5);
    expect(state.sweepBeams).toHaveLength(0);
  });

  it("sweeps the square with one hand, one full turn in the time you have", () => {
    const { state, p1, boss, run } = fight("iliescu");
    boss.hp = 1;
    hit(state, p1, boss);
    const hand = state.sweepBeams[0]!;
    expect(hand.armCount).toBe(1);
    expect(hand.telegraphDuration + hand.activeDuration).toBeCloseTo(REWIND_SEC, 5);
    expect(hand.angularSpeed * hand.activeDuration).toBeCloseTo(Math.PI * 2, 5);
    // It starts between two clocks
    for (const c of kinds(state, "clock")) {
      const toClock = Math.atan2(c.x - hand.x, c.z - hand.z);
      expect(Math.cos(toClock - hand.angle)).toBeLessThan(0.8);
    }
    const from = hand.angle;
    const ticks = run(REWIND_SEC - 0.2).filter((e) => e.kind === "sfx" && e.sound === "tick");
    expect(state.sweepBeams[0]!.angle).toBeGreaterThan(from + 6);
    expect(ticks).toHaveLength(10 + 3);
  });

  it("loses the elections of 1996 and comes back in 2000, and nobody wins while he is away", () => {
    const { state, p1, boss, run } = fight("iliescu");
    boss.bossPhase = 2;
    boss.hp = 1;
    hit(state, p1, boss);
    expect(state.enemies).not.toContain(boss);
    expect(state.awayBoss).toBe(boss);
    state.teleporter.charge = 1;
    run(3);
    expect(state.phase).toBe("playing");
    expect(state.teleporter.bossDefeated).toBe(false);
    const events = run(REWIND_SEC);
    expect(events.some((e) => e.kind === "bossSpawned")).toBe(true);
    expect(state.awayBoss).toBeNull();
    expect(state.enemies).toContain(boss);
    expect(boss.bossPhase).toBe(3);
    expect(boss.hp).toBeCloseTo((boss.maxHp * 2) / 3, -1); // no clock was smashed

    boss.hp = 1;
    hit(state, p1, boss);
    expect(state.phase).toBe("victory");
  });

  it("brings one more clock for each teammate, but not more work for each", () => {
    expect([1, 2, 3, 4].map(clocksFor)).toEqual([3, 4, 5, 6]);
    const total = [1, 4].map((players) => {
      const { state, p1, boss } = fight("iliescu", players);
      boss.hp = 1;
      hit(state, p1, boss);
      const clocks = kinds(state, "clock");
      expect(clocks).toHaveLength(clocksFor(players));
      return clocks.reduce((sum, c) => sum + c.maxHp, 0) / boss.maxHp;
    });
    expect(total[1]).toBeCloseTo(total[0]!, 2);
  });

  it("replays the path you just ran, oldest step first", () => {
    const { state, p1, boss, run } = fight("iliescu");
    boss.bossPhase = 2;
    boss.hp = boss.maxHp * 0.6;
    boss.bossPhaseTimer = 1e9;
    let x = p1.x;
    run(2.4, () => (p1.x = x += 0.05));
    state.fireballs = [];
    boss.bossPhaseTimer = 0;
    boss.bossPatternIndex = 1;
    run(1 / 60);
    const marks = state.fireballs.filter((f) => f.kind === "clock");
    expect(marks).toHaveLength(7);
    for (let i = 1; i < marks.length; i++) {
      expect(marks[i]!.targetX).toBeGreaterThan(marks[i - 1]!.targetX);
      expect(marks[i]!.telegraphDuration).toBeGreaterThan(marks[i - 1]!.telegraphDuration);
    }
  });

  it("lands on top of you in his third term, after marking the spot", () => {
    const { state, p1, boss, run } = fight("iliescu");
    boss.bossPhase = 3;
    boss.hp = boss.maxHp * 0.3;
    Object.assign(p1, { x: state.teleporter.x + 8, z: state.teleporter.z + 2 });
    boss.bossPhaseTimer = 0;
    run(1 / 60);
    expect(boss.leapTimer).toBeGreaterThan(0.8);
    const spot = state.fireballs.find((f) => f.kind === "clock")!;
    expect(Math.hypot(spot.targetX - p1.x, spot.targetZ - p1.z)).toBeLessThan(1);
    run(0.9);
    expect(boss.leapTimer).toBe(0);
    expect(Math.hypot(boss.x - spot.targetX, boss.z - spot.targetZ)).toBeLessThan(1);
  });
});

describe("Influencerul", () => {
  const four = (state: RunState): EnemyState[] => state.enemies.filter((e) => e.hp > 0 && (e.kind === "influencer" || e.kind === "clone"));

  it("stands among fake accounts of his size, each on its own side of you", () => {
    const { state, boss, run } = fight("influencer");
    run(0.1);
    const group = four(state);
    expect(group).toHaveLength(1 + FAKE_ACCOUNTS);
    expect(new Set(group.map((e) => e.slot)).size).toBe(4);
    for (const e of group) expect([e.scale, e.radius]).toEqual([boss.scale, boss.radius]);
  });

  it("does everything together with them, so only the shadow gives him away", () => {
    const { state, boss, run } = fight("influencer");
    const oldId = boss.id;
    boss.shuffleTimer = 0;
    run(0.1);
    // Everyone shouts, everyone is new on the map, and the station still knows which one is the boss
    for (const e of four(state)) expect(e.calloutTimer).toBeGreaterThan(1);
    expect(boss.id).not.toBe(oldId);
    expect(state.teleporter.bossId).toBe(boss.id);
    boss.bossPatternIndex = 2;
    boss.bossPhaseTimer = 0;
    run(1 / 60);
    for (const e of four(state)) expect(e.bossChargeTelegraph).toBeGreaterThan(0);
    run(2);
    boss.stunTimer = 1;
    const before = four(state).map((e) => ({ e, x: e.x, z: e.z }));
    run(0.5);
    for (const { e, x, z } of before) expect(Math.hypot(e.x - x, e.z - z)).toBeLessThan(0.4);
  });

  it("leaves the middle of the group safe when they all take a selfie", () => {
    const { state, boss, run } = fight("influencer");
    run(0.1);
    boss.bossPatternIndex = 1;
    boss.bossPhaseTimer = 0;
    run(1);
    const flashes = state.fireballs.filter((f) => f.kind === "flash");
    expect(flashes).toHaveLength(4);
    for (const f of flashes) expect(Math.hypot(f.targetX - boss.circleX!, f.targetZ - boss.circleZ!)).toBeGreaterThan(f.radius + 0.72);
  });

  it("blinds whoever stands next to a fake account that goes down", () => {
    const { state, p1, run } = fight("influencer");
    run(0.1);
    const fake = kinds(state, "clone")[0]!;
    fake.hp = 1;
    p1.invulnTimer = 0;
    hit(state, p1, fake);
    const flash = state.fireballs.find((f) => f.by === "clone" && f.kind === "flash")!;
    expect(Math.hypot(flash.targetX - fake.x, flash.targetZ - fake.z)).toBeLessThan(0.1);
    state.fireballs = [flash];
    const events = run(1, () => (p1.invulnTimer = 0));
    expect(events).toContainEqual({ kind: "blind", playerId: "p1" });
    expect(p1.hurtBy).not.toBeNull();
  });

  it("freezes once he is alone, then comes back with new accounts", () => {
    const { state, boss, run } = fight("influencer");
    run(0.1);
    for (const c of kinds(state, "clone")) c.hp = 0;
    run(2 / 60);
    expect(boss.stunTimer).toBeGreaterThan(2);
    expect(kinds(state, "clone")).toHaveLength(0);
    run(6);
    expect(kinds(state, "clone")).toHaveLength(FAKE_ACCOUNTS);
  });

  it("takes his fake accounts with him when he goes down", () => {
    const { state, p1, boss, run } = fight("influencer");
    run(0.1);
    boss.hp = 1;
    hit(state, p1, boss);
    run(1 / 60);
    expect(state.teleporter.bossDefeated).toBe(true);
    expect(four(state)).toHaveLength(0);
  });
});

describe("Șmecherul din Berceni", () => {
  it("shows where he will go, goes further than anyone else, and comes back for more", () => {
    const { state, p1, boss, run } = fight("smecher");
    Object.assign(boss, { x: state.teleporter.x - 6, z: state.teleporter.z - 8 });
    Object.assign(p1, { x: boss.x, z: boss.z + 14 });
    boss.bossPatternIndex = 1;
    boss.bossPhaseTimer = 0;
    run(1 / 60);
    expect(boss.bossChargeTelegraph).toBeGreaterThan(0.7);
    const from = { x: boss.x, z: boss.z };
    run(boss.bossChargeTelegraph + 0.4);
    expect(Math.hypot(boss.x - from.x, boss.z - from.z)).toBeGreaterThan(8);
    run(0.5);
    // The second run of the pattern starts right after the first
    expect(boss.bossChargeTelegraph + boss.bossChargeTimer).toBeGreaterThan(0);
  });

  it("sits in the pillar he hit, which is the time to hit him", () => {
    const { state, p1, boss, run } = fight("smecher");
    const { x, z } = state.teleporter;
    // The ballot box stands between them
    Object.assign(boss, { x: x - 8, z });
    Object.assign(p1, { x: x + 6, z });
    boss.bossPatternIndex = 0;
    boss.bossPhaseTimer = 0;
    run(1 / 60);
    const events = run(1.6);
    expect(boss.stunTimer).toBeGreaterThan(2);
    expect(boss.bossChargeTimer).toBe(0);
    expect(events.some((e) => e.kind === "toast" && e.message.startsWith("L-a băgat în stâlp"))).toBe(true);
  });

  it("calls the boys, who take your gold until you take them down", () => {
    const { state, p1, boss, run } = fight("smecher");
    boss.bossPatternIndex = 2;
    boss.bossPhaseTimer = 0;
    run(1 / 60);
    const boys = kinds(state, "cocalar");
    expect(boys).toHaveLength(3);
    const thief = boys[0]!;
    state.enemies = [boss, thief];
    boss.bossPhaseTimer = 1e6;
    Object.assign(boss, { x: p1.x + 12, z: p1.z });
    p1.gold = 50;
    p1.invulnTimer = 0;
    Object.assign(thief, { x: p1.x + 0.5, z: p1.z, stunTimer: 0 });
    run(1 / 60);
    expect(p1.gold).toBe(42);
    expect(thief.loot).toBe(8);
    thief.hp = 1;
    hit(state, p1, thief);
    expect(p1.gold).toBeGreaterThanOrEqual(42 + 16);
  });
});
