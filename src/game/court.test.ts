import { describe, expect, it } from "vitest";
import { segmentHitsCollider } from "./collision";
import { BAR_RADIUS, FREEZE_SEC, OUT_RADIUS, PAIR_DISTANCE, TERMS_TO_EXPIRE, type RuleKind } from "./court";
import { fight } from "./fightKit";
import type { EnemyState, PlayerState, SimEvent } from "./types";

/** Makes the court shout this order next. */
function order(boss: EnemyState, kind: RuleKind, terms = 0): void {
  boss.court = { rule: null, terms, nextIn: 0, throwIn: 9, bag: [kind], broken: [] };
}

const hurt = (events: SimEvent[]): number => events.filter((e) => e.kind === "damageNumber" && e.playerHit).length;

describe("Instanța Supremă", () => {
  it("„Nimeni nu mișcă!”: strikes whoever moves at the end of it, not whoever stands", () => {
    for (const moves of [false, true]) {
      const { p1, boss, run } = fight("justiceBoss");
      order(boss, "freeze");
      Object.assign(p1, { x: boss.x + 6, z: boss.z, invulnTimer: 0 });
      // Moving during the warning is fine: that is what it is for
      const before = run(1.2, undefined, { moveX: 1 });
      expect(hurt(before)).toBe(0);
      const events = run(FREEZE_SEC + 0.4, undefined, moves ? { moveX: 1 } : {});
      expect(hurt(events) > 0, String(moves)).toBe(moves);
      expect(boss.court!.terms).toBe(moves ? 0 : 1);
    }
  });

  it("holds the horde still too, and takes what it has thrown out of the air", () => {
    const { state, p1, boss, run } = fight("justiceBoss");
    Object.assign(p1, { x: boss.x + 8, z: boss.z });
    const reporter = structuredClone({ ...boss, court: undefined });
    Object.assign(reporter, { id: 5000, kind: "reporter", x: p1.x + 2, z: p1.z, speed: 5, radius: 0.7, hp: 500, maxHp: 500, damage: 9 });
    state.enemies = [boss, reporter];
    order(boss, "freeze");
    run(1 / 60);
    boss.court!.rule!.left = FREEZE_SEC + 0.01;
    state.fireballs.push({ id: 6000, kind: "news", by: "cameraman", startX: 0, startZ: 0, targetX: p1.x, targetZ: p1.z, radius: 2, damage: 10, elapsed: 0, telegraphDuration: 2, flightDuration: 0, fromBoss: false });
    run(0.1);
    expect(state.fireballs.some((f) => f.id === 6000)).toBe(false);
    expect(reporter.stunTimer).toBeGreaterThan(1);
    run(0.6);
    expect(Math.hypot(reporter.x - p1.x, reporter.z - p1.z)).toBeGreaterThan(2.3);
  });

  it("„Toată lumea afară!”: strikes everyone inside the circle around him", () => {
    for (const away of [4, OUT_RADIUS + 1.5]) {
      const { p1, boss, run } = fight("justiceBoss");
      order(boss, "out");
      run(1 / 60);
      const { rule } = boss.court!;
      const place = (): void => void Object.assign(p1, { x: rule!.x + away, z: rule!.z });
      place();
      p1.invulnTimer = 0;
      const events = run(rule!.total + 0.2, place);
      expect(hurt(events) > 0, `${away} m`).toBe(away < OUT_RADIUS);
      // The gavel also slows whoever it falls on
      expect(p1.slowTimer > 0).toBe(away < OUT_RADIUS);
      expect(boss.court!.terms).toBe(away < OUT_RADIUS ? 0 : 1);
    }
  });

  it("„Toți la bară!”: calls everyone into a circle they can run straight to", () => {
    for (let k = 0; k < 6; k++) {
      const { state, p1, boss, run } = fight("justiceBoss");
      order(boss, "bar");
      state.rngState = 1000 + k * 77;
      run(1 / 60);
      const { rule } = boss.court!;
      const d = Math.hypot(rule!.x - p1.x, rule!.z - p1.z);
      expect(d).toBeLessThan(11.5);
      expect(Math.hypot(rule!.x - boss.x, rule!.z - boss.z)).toBeGreaterThan(BAR_RADIUS + 2);
      const walls = Object.values(state.activeChunks).flatMap((c) => c.colliders);
      expect(segmentHitsCollider(p1.x, p1.z, rule!.x, rule!.z, 0.7, walls)).toBe(false);
      const goes = k % 2 === 0;
      const at = goes ? { x: rule!.x + BAR_RADIUS - 0.3, z: rule!.z } : { x: p1.x, z: p1.z };
      const stand = (): void => void Object.assign(p1, at);
      p1.invulnTimer = 0;
      const events = run(rule!.total + 0.3, stand);
      expect(hurt(events) > 0).toBe(!goes);
    }
  });

  it("„Doi câte doi!”: only in co-op, and nobody may stand alone", () => {
    const solo = fight("justiceBoss");
    order(solo.boss, "pairs");
    solo.run(1 / 60);
    expect(solo.boss.court!.rule!.kind).not.toBe("pairs");

    for (const apart of [PAIR_DISTANCE - 1, PAIR_DISTANCE + 3]) {
      const { state, p1, boss, run } = fight("justiceBoss", 2);
      const p2 = state.players.p2!;
      order(boss, "pairs");
      Object.assign(p1, { invulnTimer: 0 });
      const stand = (): void => {
        const at = (p: PlayerState, dx: number): void => void Object.assign(p, { x: boss.x + 8 + dx, z: boss.z });
        at(p1, 0);
        at(p2, apart);
      };
      const events = run(2.9, stand);
      expect(hurt(events) > 0, `${apart} m apart`).toBe(apart > PAIR_DISTANCE);
      expect(boss.court!.terms).toBe(apart > PAIR_DISTANCE ? 0 : 1);
    }
  });

  it("does not ask the last one standing for a pair, nor strikes after he is gone", () => {
    const { state, p1, boss, run } = fight("justiceBoss", 2);
    order(boss, "pairs");
    run(1);
    Object.assign(state.players.p2!, { status: "downed", hp: 0 });
    p1.invulnTimer = 0;
    expect(hurt(run(2.2))).toBe(0);
    expect(boss.court!.terms).toBe(1);

    order(boss, "out");
    run(0.5);
    expect(state.fireballs.some((f) => f.fromBoss)).toBe(true);
    boss.hp = 1;
    p1.items.coruptia = 1;
    p1.coruptiaCooldown = 0;
    Object.assign(p1, { x: boss.x + 1.5, z: boss.z, invulnTimer: 1 });
    run(0.1);
    expect(state.teleporter.bossDefeated).toBe(true);
    expect(state.fireballs.some((f) => f.fromBoss)).toBe(false);
  });

  it("lets the case expire after three orders kept in a row, and one broken order starts the count again", () => {
    const { p1, boss, run } = fight("justiceBoss");
    Object.assign(p1, { x: boss.x + 6, z: boss.z });
    order(boss, "freeze", TERMS_TO_EXPIRE - 1);
    const hp = boss.hp;
    const kept = run(3.2);
    expect(kept.some((e) => e.kind === "toast" && e.message.includes("s-a prescris"))).toBe(true);
    expect(boss.hp).toBeLessThan(hp * 0.95);
    expect(boss.stunTimer).toBeGreaterThan(3);
    expect(boss.court!.terms).toBe(0);

    boss.stunTimer = 0;
    order(boss, "freeze", TERMS_TO_EXPIRE - 1);
    const broken = run(3.2, undefined, { moveX: 1 });
    expect(broken.some((e) => e.kind === "toast" && e.message.includes("s-a întrerupt"))).toBe(true);
    expect(boss.court!.terms).toBe(0);
    expect(boss.stunTimer).toBe(0);
  });

  it("keeps out of reach of whoever has to stand still", () => {
    const { p1, boss, run } = fight("justiceBoss");
    boss.court = { rule: null, terms: 0, nextIn: 99, throwIn: 99, bag: [], broken: [] };
    for (const away of [2.5, 14]) {
      Object.assign(boss, { x: p1.x + away, z: p1.z + 6 });
      run(4);
      const d = Math.hypot(boss.x - p1.x, boss.z - p1.z);
      expect(d, `from ${away} m`).toBeGreaterThan(4.5);
      expect(d, `from ${away} m`).toBeLessThan(8.5);
    }
  });

  it("goes through every order before it repeats one", () => {
    const { boss, run } = fight("justiceBoss");
    const shouted: RuleKind[] = [];
    let last: unknown = null;
    run(45, () => {
      boss.stunTimer = 0;
      const rule = boss.court?.rule ?? null;
      if (rule && rule !== last) shouted.push(rule.kind);
      last = rule;
    });
    expect(shouted.length).toBeGreaterThanOrEqual(6);
    expect(new Set(shouted.slice(0, 3)).size).toBe(3);
    expect(new Set(shouted.slice(3, 6)).size).toBe(3);
  });
});
