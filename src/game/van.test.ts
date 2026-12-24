import { describe, expect, it } from "vitest";
import { STATIONS } from "./city";
import { fight, kinds } from "./fightKit";
import type { EnemyState, PlayerState } from "./types";
import { ANTENNAS, BEAM_LENGTH, LIVE_SEC } from "./van";

const { x: BALLOT_X, z: BALLOT_Z } = STATIONS.victoria;

/** Parks the van at a spot next to the ballot box and puts the player at another. */
function park(boss: EnemyState, p: PlayerState, van: [number, number], player: [number, number]): void {
  Object.assign(boss, { x: BALLOT_X + van[0], z: BALLOT_Z + van[1], speed: 0 });
  Object.assign(p, { x: BALLOT_X + player[0], z: BALLOT_Z + player[1] });
}

describe("Carul de Reportaj", () => {
  it("puts whoever stays in its light on air, once it has set up, and lets them go when they hide", () => {
    const { p1, boss, run } = fight("mediaBoss");
    park(boss, p1, [9, 0], [4, 6]);
    run(2.2);
    expect(p1.liveTimer).toBe(0);
    run(3);
    expect(p1.liveTimer).toBeGreaterThan(LIVE_SEC - 0.1);
    // Behind the ballot box nobody can film you
    park(boss, p1, [9, 0], [-4, 0]);
    run(LIVE_SEC + 0.2);
    expect(p1.liveTimer).toBe(0);
    run(4);
    expect(p1.liveTimer).toBe(0);
  });

  it("cannot keep up with somebody who runs around it up close, only with somebody far away", () => {
    for (const [radius, caught] of [[5, false], [19, true]] as const) {
      const { p1, boss, run } = fight("mediaBoss");
      Object.assign(boss, { x: BALLOT_X + 60, z: BALLOT_Z + 4, speed: 0 });
      let t = 0;
      let live = 0;
      run(8, () => {
        t += 1 / 60;
        const angle = (t * 10) / radius;
        Object.assign(p1, { x: boss.x + Math.sin(angle) * radius, z: boss.z + Math.cos(angle) * radius });
        if (p1.liveTimer > 0) live++;
      });
      expect(live > 0, `at ${radius} m`).toBe(caught);
    }
  });

  it("sends the crew and the flashes after whoever is on air, and the whole press runs faster", () => {
    const { state, p1, boss, run } = fight("mediaBoss");
    park(boss, p1, [9, 0], [4, 6]);
    run(6.5);
    const crew = kinds(state, "reporter");
    expect(crew.length).toBeGreaterThan(0);
    expect(state.fireballs.some((f) => f.by === "mediaBoss" && Math.hypot(f.targetX - p1.x, f.targetZ - p1.z) < 1)).toBe(true);

    const pace = (live: boolean): number => {
      const e = structuredClone(crew[0]!);
      Object.assign(e, { x: p1.x + 20, z: p1.z, steerX: 0, steerZ: 0, stunTimer: 0, way: undefined });
      state.enemies = [e];
      const from = e.x;
      run(1, () => (p1.liveTimer = live ? 1 : 0));
      return Math.hypot(e.x - from, e.z - p1.z);
    };
    expect(pace(true)).toBeGreaterThan(pace(false) * 1.1);
  });

  it("loses an antenna for each part of its health, then the connection, and has to repair it", () => {
    const { state, p1, boss, run } = fight("mediaBoss");
    park(boss, p1, [9, 0], [4, 6]);
    run(5);
    expect(boss.van!.antennas).toBe(ANTENNAS);
    boss.hp -= boss.maxHp * 0.1;
    run(0.1);
    expect(boss.van!.antennas).toBe(ANTENNAS - 1);
    expect(p1.liveTimer).toBeGreaterThan(0);
    boss.hp -= boss.maxHp * 0.18;
    const events = run(0.1);
    expect(boss.van!.antennas).toBe(0);
    expect(boss.stunTimer).toBeGreaterThan(3);
    expect(p1.liveTimer).toBe(0);
    expect(events.some((e) => e.kind === "toast" && e.message.includes("Am pierdut legătura"))).toBe(true);

    state.enemies = [boss];
    run(6);
    expect(p1.liveTimer).toBe(0);
    run(3.5);
    expect(boss.van!.antennas).toBe(ANTENNAS);
    expect(p1.liveTimer).toBeGreaterThan(0);
  });

  it("drives around you instead of standing still, and never films further than its light goes", () => {
    const { p1, boss, run } = fight("mediaBoss");
    Object.assign(p1, { x: BALLOT_X + 5, z: BALLOT_Z + 4 });
    const seen = new Set<number>();
    run(12, () => seen.add(Math.round((Math.atan2(boss.x - p1.x, boss.z - p1.z) * 4) / Math.PI)));
    expect(seen.size).toBeGreaterThan(3);
    boss.speed = 0;
    Object.assign(boss, { x: p1.x, z: p1.z - BEAM_LENGTH - 6 });
    run(LIVE_SEC + 0.2);
    expect(p1.liveTimer).toBe(0);
  });

  it("takes nobody off the air by dying twice: when it goes down, the show is over", () => {
    const { state, p1, boss, run } = fight("mediaBoss");
    park(boss, p1, [9, 0], [4, 6]);
    run(5);
    expect(p1.liveTimer).toBeGreaterThan(0);
    boss.hp = 1;
    p1.items.coruptia = 1;
    p1.coruptiaCooldown = 0;
    Object.assign(p1, { x: boss.x + 1.5, z: boss.z });
    run(0.1);
    expect(state.teleporter.bossDefeated).toBe(true);
    expect(p1.liveTimer).toBe(0);
  });
});
