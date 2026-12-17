import { describe, expect, it } from "vitest";
import { createRunState } from "./simulation";
import { MAX_GROUND_ZONES, spawnGroundZone, tickGroundZones } from "./zones";

describe("zones", () => {
  it("caps ground zones at MAX_GROUND_ZONES by evicting the oldest", () => {
    const state = createRunState("z-cap", [{ id: "p1", name: "P1" }]);
    const first = spawnGroundZone(state, {
      ownerId: "p1",
      kind: "toxic",
      x: 0,
      z: 0,
      radius: 2.6,
      duration: 3,
      tickInterval: 0.45,
      damagePerTick: 22,
      slowFactor: 0,
      healPerTick: 0,
    });
    for (let i = 0; i < MAX_GROUND_ZONES; i++) {
      spawnGroundZone(state, {
        ownerId: "p1",
        kind: "toxic",
        x: i,
        z: 0,
        radius: 2.6,
        duration: 3,
        tickInterval: 0.45,
        damagePerTick: 22,
        slowFactor: 0,
        healPerTick: 0,
      });
    }
    expect(state.groundZones).toHaveLength(MAX_GROUND_ZONES);
    expect(state.groundZones.some((z) => z.id === first.id)).toBe(false);
  });

  it("ticks whiskey damage + max-clamped slow, holy ally healing, and expires zones", () => {
    const state = createRunState("z-tick", [
      { id: "p1", name: "P1", characterId: "becali" },
      { id: "p2", name: "P2" },
    ]);
    state.players.p1!.x = 0;
    state.players.p1!.z = 0;
    state.players.p1!.hp = 50;
    state.players.p2!.x = 30;
    state.players.p2!.hp = 50;

    state.enemies.push({
      id: 1,
      kind: "reporter",
      x: 1,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 200,
      maxHp: 200,
      radius: 0.72,
      speed: 4,
      damage: 9,
      scale: 1,
      xpValue: 10,
      goldValue: 3,
      knockbackResist: 0,
      ignoreLow: false,
      stunTimer: 0,
      primaryStunCooldown: 0,
      slowTimer: 0,
      slowFactor: 0,
      corruptedTimer: 0,
      hitFlashTimer: 0,
      attackCooldown: 0,
      fuseTimer: 0,
      fuseDuration: 0.52,
      bossPhase: 1,
      phaseTransitionTimer: 0,
      calloutTimer: 0,
      bossPhaseTimer: 0,
      bossChargeTimer: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 0,
      bossChargeTelegraph: 0,
      bossPatternIndex: 0,
    });

    spawnGroundZone(state, {
      ownerId: "p1",
      kind: "whiskey",
      x: 0,
      z: 0,
      radius: 4.4,
      duration: 1.0,
      tickInterval: 0.45,
      damagePerTick: 18,
      slowFactor: 0.55,
      healPerTick: 0,
    });
    spawnGroundZone(state, {
      ownerId: "p1",
      kind: "whiskey",
      x: 0,
      z: 0,
      radius: 4.4,
      duration: 1.0,
      tickInterval: 0.45,
      damagePerTick: 18,
      slowFactor: 0.3,
      healPerTick: 0,
    });
    spawnGroundZone(state, {
      ownerId: "p1",
      kind: "holy",
      x: 0,
      z: 0,
      radius: 6.2,
      duration: 1.0,
      tickInterval: 0.5,
      damagePerTick: 16,
      slowFactor: 0,
      healPerTick: 3,
    });

    const healed: Record<string, number> = {};
    let dmgTotal = 0;
    tickGroundZones(state, 0.5, {
      damageEnemy: (_e, amt) => {
        dmgTotal += amt;
      },
      healPlayer: (p, amt) => {
        healed[p.id] = (healed[p.id] ?? 0) + amt;
      },
    });
    expect(dmgTotal).toBe(18 + 18 + 16);
    expect(state.enemies[0]!.slowFactor).toBeCloseTo(0.55, 4);
    expect(state.enemies[0]!.slowTimer).toBeCloseTo(0.8, 4);
    expect(healed.p1).toBe(3);
    expect(healed.p2).toBeUndefined();

    // Advance past duration -> expired
    tickGroundZones(state, 0.6, { damageEnemy: () => {}, healPlayer: () => {} });
    expect(state.groundZones).toHaveLength(0);
  });

  it("temporal ground zone waits tickInterval before first tick, damages & slows alive players, and ignores enemies", () => {
    const state = createRunState("z-temp", [{ id: "p1", name: "P1", characterId: "basescu" }]);
    const p1 = state.players.p1!;
    p1.x = 0;
    p1.z = 0;
    p1.invulnTimer = 0;
    state.enemies.push({
      id: 9,
      kind: "reporter",
      x: 0.5,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 100,
      maxHp: 100,
      radius: 0.72,
      speed: 4,
      damage: 9,
      scale: 1,
      xpValue: 10,
      goldValue: 3,
      knockbackResist: 0,
      ignoreLow: false,
      stunTimer: 0,
      primaryStunCooldown: 0,
      slowTimer: 0,
      slowFactor: 0,
      corruptedTimer: 0,
      hitFlashTimer: 0,
      attackCooldown: 0,
      fuseTimer: 0,
      fuseDuration: 0.52,
      bossPhase: 1,
      phaseTransitionTimer: 0,
      calloutTimer: 0,
      bossPhaseTimer: 0,
      bossChargeTimer: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 0,
      bossChargeTelegraph: 0,
      bossPatternIndex: 0,
    });

    const z = spawnGroundZone(state, {
      ownerId: "enemy",
      kind: "temporal",
      x: 0,
      z: 0,
      radius: 4.6,
      duration: 5.5,
      tickInterval: 0.65,
      damagePerTick: 8,
      slowFactor: 0.4,
      healPerTick: 0,
    });
    expect(z.tickTimer).toBeCloseTo(0.65, 3);

    let enemyHits = 0;
    let playerDmg = 0;
    let playerSlow = 0;
    const hooks = {
      damageEnemy: () => {
        enemyHits++;
      },
      healPlayer: () => {},
      damagePlayerTemporal: (_p: typeof p1, amt: number) => {
        playerDmg += amt;
      },
      slowPlayer: (_p: typeof p1, factor: number) => {
        playerSlow = factor;
      },
    };

    // Short tick (0.2s < 0.65s arming delay): zero spawn-frame hit
    tickGroundZones(state, 0.2, hooks);
    expect(playerDmg).toBe(0);
    expect(enemyHits).toBe(0);

    // Remaining 0.5s crosses 0.65s -> hits & slows player, ignores enemy
    tickGroundZones(state, 0.5, hooks);
    expect(playerDmg).toBe(8);
    expect(playerSlow).toBeCloseTo(0.4, 3);
    expect(enemyHits).toBe(0);
  });
});
