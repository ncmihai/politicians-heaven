import { describe, expect, it } from "vitest";
import {
  BOT_SHARED_AFTER,
  BUCKET_LEAST,
  SURROUNDED,
  TROLL_HOLDS,
  VOTER_SEC,
  WIND_SEC,
  bucketPrice,
  deskStops,
  hasRoomFor,
  localFor,
  turfAt,
  windAt,
} from "./crowd";
import { STATIONS } from "./city";
import { idle, kinds } from "./fightKit";
import { createRunState, spawnSquad, stepSimulation } from "./simulation";
import type { EnemyKind, EnemyState, PlayerInput, PlayerState, RunState, SimEvent } from "./types";

/** The square in front of Gara de Nord, with nobody on it but those a test asks for. */
function square(players = 1): { state: RunState; p: PlayerState; come: (kind: EnemyKind, x: number, z: number) => EnemyState[]; run: (seconds: number, input?: Partial<PlayerInput>, each?: () => void) => SimEvent[] } {
  const ids = Array.from({ length: players }, (_, i) => `p${i + 1}`);
  const state = createRunState("crowd", ids.map((id) => ({ id, name: id })));
  state.nextEliteAtSec = state.nextNewsAtSec = state.places.nextTrainAt = Infinity;
  const p = state.players.p1!;
  // They only start shooting when a test asks them to
  for (const id of ids) Object.assign(state.players[id]!, { invulnTimer: 0, x: 0, z: 0 });
  const run = (seconds: number, input: Partial<PlayerInput> = {}, each: () => void = () => {}): SimEvent[] => {
    const events: SimEvent[] = [];
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      state.spawnAccumulator = -1e9;
      each();
      events.push(...stepSimulation(state, Object.fromEntries(ids.map((id) => [id, idle(state.tick + 1, input)])), 1 / 60));
    }
    return events;
  };
  run(1 / 60);
  const come = (kind: EnemyKind, x: number, z: number): EnemyState[] => {
    const before = new Set(state.enemies.map((e) => e.id));
    spawnSquad(state, kind, x, z, []);
    return state.enemies.filter((e) => !before.has(e.id));
  };
  return { state, p, come, run };
}
const far = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

describe("game/crowd", () => {
  it("reporters stand around you on all sides, and only an outstretched arm hurts", () => {
    const { state, p, come, run } = square();
    for (let i = 0; i < 5; i++) come("reporter", 9, i - 2);
    p.hp = p.maxHp = 1e6;
    run(5);
    const all = kinds(state, "reporter");
    const angles = all.map((e) => Math.atan2(e.x, e.z)).sort((a, b) => a - b);
    const gaps = angles.map((a, i) => (angles[(i + 1) % angles.length]! - a + Math.PI * 2) % (Math.PI * 2));
    // They all came from one side, and left no way out wider than a third of the circle
    expect(Math.max(...gaps)).toBeLessThan(2.1);
    expect(all.every((e) => far(e, p) > 1.6)).toBe(true);
    expect(p.hp).toBeLessThan(1e6);
    // With so many of them you cannot run
    expect(all.length).toBeGreaterThanOrEqual(SURROUNDED);
    expect(p.slowFactor).toBeGreaterThan(0.2);
  });

  it("a blow can be seen coming, and stepping back is enough", () => {
    const { p, come, run } = square();
    const [e] = come("reporter", 2.3, 0) as [EnemyState];
    e.attackCooldown = 0;
    run(0.1);
    expect(e.windup).toBeGreaterThan(0);
    const { hp } = p;
    p.x = -3;
    run(0.6);
    expect(p.hp).toBeGreaterThanOrEqual(hp);
  });

  it("paparazzi ride around you, brake for the flash and are off again", () => {
    const { state, p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    const [e] = come("paparazzi", 12, 0) as [EnemyState];
    let flashes = 0;
    const distances: number[] = [];
    run(12, {}, () => {
      if (state.fireballs.some((f) => f.kind === "flash" && f.elapsed < 1 / 60)) flashes++;
      distances.push(far(e, p));
    });
    expect(flashes).toBeGreaterThanOrEqual(2);
    expect(Math.min(...distances)).toBeLessThan(4.5);
    // Between two flashes he is far away again
    expect(distances.slice(-300).some((d) => d > 8)).toBe(true);
  });

  it("the scooter knocks over whoever stands behind its rider", () => {
    const { p, come, run } = square();
    const [rider] = come("paparazzi", 5, 0) as [EnemyState];
    const [behind, aside] = [come("anchor", 9, 0)[0]!, come("anchor", 8, 5)[0]!];
    rider.hp = 1;
    rider.attackCooldown = 9;
    run(0.5, { fire: true, aimX: 10, aimZ: 0 }, () => Object.assign(rider, { x: 5, z: 0 }));
    expect(rider.hp).toBeLessThanOrEqual(0);
    expect(behind.stunTimer).toBeGreaterThan(0);
    expect(aside.stunTimer).toBe(0);
    expect(p.kills).toBe(1);
  });

  it("the desk stops what you throw from the front, not from behind, and it breaks", () => {
    expect(deskStops({ guard: 10, yaw: 0 }, 0, -20)).toBe(true);
    expect(deskStops({ guard: 10, yaw: 0 }, 0, 20)).toBe(false);
    expect(deskStops({ guard: 10, yaw: 0 }, 20, 0)).toBe(false);
    expect(deskStops({ guard: 0, yaw: 0 }, 0, -20)).toBe(false);

    const { state, p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    const [e] = come("anchor", 8, 0) as [EnemyState];
    const [covered] = come("cameraman", 10.5, 0) as [EnemyState];
    e.yaw = -Math.PI / 2;
    const full = e.hp;
    const events = run(1.2, { fire: true, aimX: 20, aimZ: 0 }, () => Object.assign(covered, { x: 10.5, z: 0 }));
    expect(e.guard).toBeLessThan(Math.round(full * 0.7));
    expect(e.hp).toBe(full);
    expect(covered.hp).toBe(covered.maxHp);
    expect(events.some((x) => x.kind === "sfx" && x.sound === "desk")).toBe(true);
    e.guard = 1;
    run(0.8, { fire: true, aimX: 20, aimZ: 0 });
    expect(e.guard).toBe(0);
    expect(e.stunTimer).toBeGreaterThan(0);
    run(1.5, { fire: true, aimX: 20, aimZ: 0 });
    expect(e.hp).toBeLessThan(full);
    expect(state.phase).toBe("playing");
  });

  it("he turns more slowly than you can go around him", () => {
    const { p, come, run } = square();
    const [e] = come("anchor", 4, 0) as [EnemyState];
    e.yaw = -Math.PI / 2;
    e.speed = 0;
    // Half a circle at the speed of a candidate
    for (let i = 0; i <= 60; i++) {
      const a = -Math.PI / 2 + (i / 60) * Math.PI;
      Object.assign(p, { x: 4 + Math.sin(a) * 3.5, z: Math.cos(a) * 3.5 });
      run(1 / 60);
    }
    expect(deskStops(e, e.x - p.x, e.z - p.z)).toBe(false);
  });

  it("nobody the troll writes for can fall, until he does", () => {
    const { state, p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    const crowd = [come("cameraman", 10, 0), come("cameraman", 10, 3), come("cameraman", 10, -3)].flat();
    const [troll] = come("troll", 15, 0) as [EnemyState];
    for (const e of [...crowd, troll]) e.speed = 0;
    run(3);
    expect(crowd.every((e) => e.heldBy === troll.id)).toBe(true);
    for (const e of crowd) e.hp = 2;
    run(1.5, { fire: true, aimX: 10, aimZ: 0 });
    expect(crowd[0]!.hp).toBe(1);
    expect(state.totalKills).toBe(0);
    crowd[1]!.hp = 40;
    // He goes down, and with him the one who should have fallen long ago; not the one who still has some life left
    troll.hp = 1;
    Object.assign(troll, { x: 4, z: 0 });
    const events = run(1, { fire: true, aimX: 4, aimZ: 0 });
    expect(troll.hp).toBeLessThanOrEqual(0);
    expect(events.filter((e) => e.kind === "fell").map((e) => (e.kind === "fell" ? e.id : 0))).toEqual(expect.arrayContaining([troll.id, crowd[0]!.id]));
    expect(crowd[1]!.hp).toBeGreaterThan(0);
    expect(crowd[1]!.heldBy).toBeUndefined();
  });

  it("a troll holds up only so many, and backs away from you", () => {
    const { state, p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    for (let i = 0; i < 8; i++) come("cameraman", 12, i - 4)[0]!.speed = 0;
    const [troll] = come("troll", 14, 0) as [EnemyState];
    run(6);
    expect(state.enemies.filter((e) => e.heldBy === troll.id)).toHaveLength(TROLL_HOLDS);
    Object.assign(troll, { x: 6, z: 0 });
    run(1);
    expect(far(troll, p)).toBeGreaterThan(7.5);
  });

  it("a bot left alone becomes two, and the copy is worth nothing", () => {
    const { state, p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    const pack = come("bot", 20, 0);
    expect(pack).toHaveLength(5);
    for (const b of pack) b.speed = 0;
    run(BOT_SHARED_AFTER + 1.5);
    const bots = kinds(state, "bot");
    expect(bots.length).toBeGreaterThanOrEqual(9);
    const copy = bots.find((b) => b.copy)!;
    const kills = state.totalKills;
    const drops = state.drops.length;
    state.enemies = [copy];
    Object.assign(copy, { x: 4, z: 0, speed: 0, share: 99 });
    run(1, { fire: true, aimX: 4, aimZ: 0 });
    expect(copy.hp).toBeLessThanOrEqual(0);
    expect(state.totalKills).toBe(kills);
    expect(state.drops).toHaveLength(drops);
  });

  it("bots never fill the street", () => {
    const { state, p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    for (let i = 0; i < 4; i++) come("bot", 22, i * 2 - 4);
    for (const b of state.enemies) b.speed = 0;
    run(30);
    expect(kinds(state, "bot").length).toBeLessThanOrEqual(30);
    expect(hasRoomFor(state, "bot")).toBe(false);
  });

  it("walking away is enough at the start, but nobody outruns DEZASTRU", () => {
    const wounds = (minute: number): number => {
      const { state, p, come, run } = square();
      state.elapsed = minute * 60;
      for (let i = 0; i < 6; i++) come("reporter", Math.sin(i) * 7, Math.cos(i) * 7);
      for (const e of state.enemies) e.hp = e.maxHp = 1e9;
      p.hp = p.maxHp = 1e6;
      run(1);
      p.hp = 1e6;
      p.invulnTimer = 0;
      let t = 0;
      // Round and round, as fast as he can walk
      run(8, {}, () => {
        t += 1 / 60;
        p.x = Math.cos(t * 0.9) * 11 - 11;
        p.z = Math.sin(t * 0.9) * 11;
        p.vx = -Math.sin(t * 0.9) * 9.9;
        p.vz = Math.cos(t * 0.9) * 9.9;
      });
      return 1e6 - p.hp;
    };
    expect(wounds(17)).toBeGreaterThan(300);
    expect(wounds(1)).toBeLessThan(wounds(17) / 4);
  });

  it("the squad comes round the corner for somebody who hides behind a house", () => {
    const { state, p, come, run } = square();
    const house = Object.values(state.activeChunks).flatMap((c) => c.colliders).flatMap((c) => (c.kind === "aabb" && c.heightClass === "tall" ? [c] : [])).sort((a, b) => Math.hypot(a.minX, a.minZ) - Math.hypot(b.minX, b.minZ))[0]!;
    const z = (house.minZ + house.maxZ) / 2;
    Object.assign(p, { x: house.minX - 1.6, z, hp: 1e6, maxHp: 1e6 });
    run(1 / 60);
    come("masked", house.maxX + 2.5, z);
    let charged = false;
    run(9, {}, () => { charged ||= state.enemies.some((e) => e.bossChargeTelegraph > 0); });
    expect(charged).toBe(true);
  });

  it("the squad shows where it will go, charges in line, and a wall takes the fight out of it", () => {
    const { state, p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    const squad = come("masked", 14, 0);
    expect(squad).toHaveLength(4);
    let warned = 0;
    let speed = 0;
    run(8, {}, () => {
      if (squad.every((e) => e.bossChargeTelegraph > 0)) warned += 1 / 60;
      if (squad[0]!.bossChargeTimer > 0) speed = Math.max(speed, Math.hypot(squad[0]!.vx, squad[0]!.vz));
    });
    expect(warned).toBeGreaterThan(0.8);
    expect(speed).toBeGreaterThan(12);
    expect(p.hp).toBeLessThan(1e6);

    // Out of the way in time, with a wall behind you
    state.enemies = [squad[0]!];
    const wall = Object.values(state.activeChunks).flatMap((c) => c.colliders).filter((c) => c.kind === "aabb" && c.heightClass === "tall").sort((a, b) => (a.kind === "aabb" && b.kind === "aabb" ? Math.hypot(a.minX, a.minZ) - Math.hypot(b.minX, b.minZ) : 0))[0]!;
    if (wall.kind !== "aabb") throw new Error("no wall");
    const z = (wall.minZ + wall.maxZ) / 2;
    Object.assign(squad[0]!, { x: wall.minX - 4, z, bossChargeDirX: 1, bossChargeDirZ: 0, bossChargeTelegraph: 0.1, bossChargeTimer: 0, stunTimer: 0 });
    Object.assign(p, { x: wall.minX - 12, z });
    run(0.9);
    expect(squad[0]!.stunTimer).toBeGreaterThan(1);
  });

  it("nothing you throw touches the voter; gold does", () => {
    const { state, p, come, run } = square();
    const [e] = come("voter", 5, 0) as [EnemyState];
    p.gold = 200;
    const behind = come("cameraman", 8, 0)[0]!;
    behind.speed = 0;
    const events = run(3, { fire: true, aimX: 8, aimZ: 0 });
    expect(e.hp).toBe(e.maxHp);
    // The throws went past her
    expect(behind.hp).toBeLessThan(behind.maxHp);
    expect(e.convincedTimer).toBeGreaterThan(VOTER_SEC - 4);
    expect(events.some((x) => x.kind === "toast" && x.message.includes("te votează"))).toBe(true);
    run(VOTER_SEC + 1);
    expect(state.enemies.includes(e)).toBe(false);
  });

  it("the voter asks for a share of what you have, and with empty pockets you get the bucket", () => {
    expect(bucketPrice(0)).toBe(BUCKET_LEAST);
    expect(bucketPrice(1000)).toBe(80);
    expect(bucketPrice(1e6)).toBe(150);
    const { p, come, run } = square();
    come("voter", 3, 0);
    p.gold = 0;
    const { hp } = p;
    run(2.5);
    expect(p.hp).toBeLessThan(hp);
    expect(p.gold).toBe(0);
  });

  it("the wind turns all the turncoats at once", () => {
    expect(windAt(1)).toMatchObject({ withYou: false });
    expect(windAt(WIND_SEC + 1)).toMatchObject({ withYou: true });
    expect(windAt(WIND_SEC + 1).left).toBeCloseTo(WIND_SEC - 1, 5);
    const { state, p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    state.elapsed = 4 * WIND_SEC - 0.5;
    const [a, b] = [come("turncoat", 6, 0)[0]!, come("turncoat", 0, 6)[0]!];
    const foe = come("cameraman", 7, 2)[0]!;
    foe.speed = 0;
    run(0.4);
    expect(a.convincedTimer ?? 0).toBeGreaterThan(0);
    run(0.3);
    expect([a, b].map((e) => e.convincedTimer ?? 0)).toEqual([0, 0]);
    // With you again: he goes for the press, and your throws pass through him
    run(WIND_SEC);
    expect(a.convincedTimer).toBeGreaterThan(0);
    run(3);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });

  it("the man with the newspaper comes only while you look away", () => {
    const { p, come, run } = square();
    p.hp = p.maxHp = 1e6;
    const [e] = come("agent", 14, 0) as [EnemyState];
    run(1.5, { aimX: 10, aimZ: 0 });
    expect(e.reading).toBe(true);
    expect(far(e, { x: 14, z: 0 })).toBeLessThan(0.5);
    run(2.5, { aimX: -10, aimZ: 0 });
    expect(e.reading).toBe(false);
    expect(far(e, p)).toBeLessThan(4);
    run(1.5, { aimX: -10, aimZ: 0 });
    expect(p.hp).toBeLessThan(1e6);
    // Caught in the act, he goes back to his paper
    const { hp } = p;
    run(2, { aimX: 10, aimZ: 0 });
    expect(p.hp).toBeGreaterThanOrEqual(hp);
  });

  it("every part of the city has its own people", () => {
    const { state, p } = square();
    const met = (at: { x: number; z: number }): Set<EnemyKind> => {
      Object.assign(p, { x: at.x, z: at.z });
      let r = 0;
      return new Set(Array.from({ length: 50 }, () => localFor(state, p, "reporter", () => (r += 0.0199) % 1)));
    };
    expect(met({ x: 0, z: 0 })).toEqual(new Set(["reporter"]));
    expect(met(STATIONS.pipera)).toEqual(new Set(["bot", "reporter"]));
    expect(met(STATIONS.justitie)).toEqual(new Set(["masked", "reporter"]));
    expect(met(STATIONS.victoria)).toEqual(new Set(["voter", "reporter"]));
    expect(met(STATIONS.berceni)).toEqual(new Set(["cocalar", "reporter"]));
    expect(met(STATIONS.parlament)).toEqual(new Set(["turncoat", "agent", "reporter"]));
    expect(turfAt(0, 0)).toBeNull();
    expect(localFor(state, p, "cameraman", () => 0)).toBe("cameraman");
  });
});
