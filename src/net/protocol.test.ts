import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createRunState } from "../game/simulation";
import { PROTOCOL_VERSION, packSnapshot, round2, unpackPlayer, unpackSnapshotEntities } from "./protocol";

describe("net/protocol", () => {
  it("rounds numbers to 2 decimals without emitting -0", () => {
    expect(round2(1.236)).toBe(1.24);
    expect(round2(-3.454)).toBe(-3.45);
    expect(Object.is(round2(-0.001), 0)).toBe(true);
  });

  it("packs slim render-only DTOs omitting chunks/rng/internal cooldowns and preserves key render fields", () => {
    const state = createRunState(
      "proto-seed",
      [
        { id: "p1", name: "Alice", characterId: "vadim" },
        { id: "p2", name: "Bob", characterId: "basescu" },
      ],
      { pauseOnLevelUp: false },
    );
    state.players.p1!.x = 1.2345;
    state.players.p1!.z = -4.999;
    state.players.p1!.items.coruptia = 3;
    state.players.p1!.synergies = ["mita_sistemica"];
    state.openedChestIds["chest_0_0_0"] = true;
    state.enemies.push({
      id: 10,
      kind: "iliescu",
      x: 12.3456,
      z: -8.7654,
      vx: 1.111,
      vz: -2.222,
      knockVx: 0,
      knockVz: 0,
      yaw: 0.789,
      hp: 450,
      maxHp: 900,
      radius: 1.4,
      speed: 3.2,
      damage: 20,
      scale: 2.1,
      xpValue: 100,
      goldValue: 100,
      knockbackResist: 0.9,
      ignoreLow: true,
      stunTimer: 0,
      primaryStunCooldown: 0,
      slowTimer: 0,
      slowFactor: 0,
      corruptedTimer: 0.5,
      hitFlashTimer: 0.123,
      attackCooldown: 1.5,
      fuseTimer: 0,
      fuseDuration: 0.52,
      bossPhase: 2,
      phaseTransitionTimer: 0.4,
      calloutTimer: 1.75,
      bossPhaseTimer: 4,
      bossChargeTimer: 0.2,
      bossChargeDirX: 1,
      bossChargeDirZ: 0,
      bossChargeTelegraph: 0.35,
      bossPatternIndex: 2,
    });
    state.drops.push({ id: 20, kind: "xp", x: 3.333, z: 4.444, value: 45, age: 1.2 });
    state.fireballs.push({
      id: 30,
      kind: "clock",
      startX: 1,
      startZ: 2,
      targetX: 5.555,
      targetZ: 6.666,
      radius: 2.5,
      damage: 30,
      elapsed: 0.456,
      telegraphDuration: 0.8,
      flightDuration: 0.6,
      fromBoss: true,
    });
    state.mortars.push({
      id: 31,
      ownerId: "p2",
      kind: "whiskey",
      startX: 0,
      startZ: 0,
      targetX: 7,
      targetZ: 8,
      radius: 4.4,
      damage: 58,
      elapsed: 0.2,
      flightDuration: 0.7,
    });
    state.projectiles.push({
      id: 32,
      ownerId: "p1",
      kind: "nokia",
      x: 2.222,
      z: 3.333,
      vx: 20,
      vz: 0,
      damage: 25,
      radius: 0.3,
      life: 0.8,
      maxLife: 1.0,
      pierceLeft: 0,
      hitEnemyIds: [10],
      explosiveRadius: 0,
      explosiveDamage: 0,
      homingTurnRate: 0,
      knockback: 6,
    });
    state.briefcases.push({
      id: 33,
      ownerId: "p1",
      angle: 1.234,
      orbitRadius: 2.5,
      x: 3,
      z: 4,
      damage: 18,
      hitCooldowns: { 10: 0.5 },
    });

    const snap = packSnapshot(state, "p2");
    const raw = JSON.stringify(snap);
    expect(raw).not.toContain("activeChunks");
    expect(raw).not.toContain("rngState");
    expect(raw).not.toContain("hitEnemyIds");
    expect(raw).not.toContain("hitCooldowns");
    expect(snap.hostId).toBe("p2");
    expect(snap.worldPlayerCount).toBe(2);
    expect(snap.openedChestIds).toEqual(["chest_0_0_0"]);
    expect(Object.keys(snap.players[0]!.it)).toEqual(["coruptia"]);

    const p1 = unpackPlayer(snap.players[0]!);
    expect(p1.x).toBe(1.23);
    expect(p1.z).toBe(-5);
    expect(p1.items.coruptia).toBe(3);
    expect(p1.items.cadenta).toBe(0);
    expect(p1.synergies).toEqual(["mita_sistemica"]);

    const entities = unpackSnapshotEntities(snap);
    expect(entities.enemies[0]!.calloutTimer).toBe(1.75);
    expect(entities.enemies[0]!.bossPhase).toBe(2);
    expect(entities.enemies[0]!.phaseTransitionTimer).toBe(0.4);
    expect(entities.enemies[0]!.bossChargeTelegraph).toBe(0.35);
    expect(entities.enemies[0]!.x).toBe(12.35);
    expect(entities.drops[0]!.value).toBe(45);
    expect(entities.fireballs[0]!.kind).toBe("clock");
    expect(entities.fireballs[0]!.fromBoss).toBe(true);
    expect(entities.mortars[0]!.kind).toBe("whiskey");
    expect(entities.openedChestIds).toEqual({ chest_0_0_0: true });
  });

  it("packs protocol 0.4.0 territorial bear, handcuff fuseTimer, sweepBeams, and heal drops cleanly", () => {
    expect(PROTOCOL_VERSION).toBe("0.4.0");
    const state = createRunState("proto-040", [{ id: "p1", name: "Alice", characterId: "vadim" }], {
      pauseOnLevelUp: false,
    });
    const baseEnemy = {
      x: 10,
      z: 10,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 185,
      maxHp: 185,
      radius: 0.95,
      speed: 6.2,
      damage: 20,
      scale: 1.25,
      xpValue: 45,
      goldValue: 22,
      knockbackResist: 0.55,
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
      bossPhase: 1 as const,
      phaseTransitionTimer: 0,
      calloutTimer: 0,
      bossPhaseTimer: 0,
      bossChargeTimer: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 0,
      bossChargeTelegraph: 0,
      bossPatternIndex: 0,
    };
    state.enemies.push(
      { ...baseEnemy, id: 101, kind: "bear", territorialState: "idle" },
      { ...baseEnemy, id: 102, kind: "bear", territorialState: "aggro", calloutTimer: 1.2 },
      { ...baseEnemy, id: 103, kind: "handcuff", fuseTimer: 0.35, fuseDuration: 0.52 },
    );
    state.drops.push({ id: 201, kind: "heal", x: 5.5, z: -2.25, value: 15, age: 0 });
    state.sweepBeams.push({
      id: 301,
      ownerEnemyId: 99,
      x: 4.5,
      z: -3.25,
      angle: 1.15,
      angularSpeed: 1.15,
      armCount: 2,
      length: 15.5,
      halfWidth: 0.85,
      damage: 24,
      elapsed: 0.9,
      telegraphDuration: 0.75,
      activeDuration: 1.85,
      playerHitCooldowns: { p1: 0.3 },
    });

    const snap = packSnapshot(state, "p1");
    expect(snap.enemies[0]!.ts).toBeUndefined();
    expect(snap.enemies[1]!.ts).toBe(1);
    expect(snap.enemies[2]!.ft).toBe(0.35);
    expect(snap.drops[0]!.k).toBe("heal");
    expect(snap.sweepBeams).toHaveLength(1);
    expect(snap.sweepBeams[0]!.w).toBe(1.15);

    const unpacked = unpackSnapshotEntities(snap);
    expect(unpacked.enemies[0]!.territorialState).toBe("idle");
    expect(unpacked.enemies[1]!.territorialState).toBe("aggro");
    expect(unpacked.enemies[2]!.fuseTimer).toBe(0.35);
    expect(unpacked.enemies[2]!.fuseDuration).toBeCloseTo(0.52, 4);
    expect(unpacked.drops[0]!.kind).toBe("heal");
    expect(unpacked.sweepBeams).toHaveLength(1);
    expect(unpacked.sweepBeams[0]!.angularSpeed).toBeCloseTo(1.15, 2);
    expect(unpacked.sweepBeams[0]!.length).toBe(15.5);
  });

  it("stays within the realistic worst-case bandwidth envelope for 120 enemies + 180 drops + 40 projectiles + 4 players", () => {
    const state = createRunState(
      "bw-seed",
      [
        { id: "p1", name: "P1", characterId: "sosoaca" },
        { id: "p2", name: "P2", characterId: "vadim" },
        { id: "p3", name: "P3", characterId: "basescu" },
        { id: "p4", name: "P4", characterId: "becali" },
      ],
      { pauseOnLevelUp: false },
    );
    for (let i = 0; i < 120; i++) {
      state.enemies.push({
        id: 100 + i,
        kind: i % 2 === 0 ? "reporter" : "paparazzi",
        x: i * 1.37 - 40,
        z: (i * 2.13) % 80 - 40,
        vx: 1.5,
        vz: -1.2,
        knockVx: 0,
        knockVz: 0,
        yaw: (i * 0.31) % 3,
        hp: 40 + (i % 30),
        maxHp: 80,
        radius: 0.7,
        speed: 3.1,
        damage: 8,
        scale: 1,
        xpValue: 10,
        goldValue: 5,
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
    }
    for (let i = 0; i < 180; i++) {
      state.drops.push({ id: 500 + i, kind: i % 3 === 0 ? "gold" : "xp", x: i * 0.83 - 30, z: (i * 1.71) % 60, value: 12, age: 0.5 });
    }
    for (let i = 0; i < 40; i++) {
      state.projectiles.push({
        id: 900 + i,
        ownerId: `p${(i % 4) + 1}`,
        kind: "muzzle",
        x: i * 0.9,
        z: -i * 0.7,
        vx: 25,
        vz: -10,
        damage: 18,
        radius: 0.3,
        life: 0.5,
        maxLife: 1,
        pierceLeft: 0,
        hitEnemyIds: [100, 101],
        explosiveRadius: 0,
        explosiveDamage: 0,
        homingTurnRate: 0,
        knockback: 4,
      });
    }
    for (let i = 0; i < 6; i++) {
      state.briefcases.push({ id: 1000 + i, ownerId: "p1", angle: i, orbitRadius: 2.5, x: i, z: -i, damage: 15, hitCooldowns: {} });
    }
    for (let i = 0; i < 4; i++) {
      state.fireballs.push({
        id: 1100 + i,
        kind: "news",
        startX: 0,
        startZ: 0,
        targetX: 10 + i,
        targetZ: 5,
        radius: 2,
        damage: 20,
        elapsed: 0.3,
        telegraphDuration: 0.8,
        flightDuration: 0.5,
        fromBoss: false,
      });
      state.mortars.push({
        id: 1200 + i,
        ownerId: "p2",
        kind: "sarma",
        startX: 0,
        startZ: 0,
        targetX: -10 - i,
        targetZ: 3,
        radius: 3.6,
        damage: 40,
        elapsed: 0.25,
        flightDuration: 0.8,
      });
      state.groundZones.push({
        id: 1300 + i,
        ownerId: "p3",
        kind: "toxic",
        x: i * 4,
        z: i * 2,
        radius: 2.6,
        remaining: 2,
        duration: 3,
        tickTimer: 0,
        tickInterval: 0.4,
        damagePerTick: 10,
        slowFactor: 0.2,
        healPerTick: 0,
      });
    }

    const json = JSON.stringify({ type: "snapshot", snapshot: packSnapshot(state, "p1"), events: [] });
    const rawBytes = Buffer.byteLength(json);
    const deflatedBytes = deflateRawSync(json, { level: 1 }).byteLength;
    expect(rawBytes).toBeLessThanOrEqual(28_000);
    expect(deflatedBytes).toBeLessThanOrEqual(7_500);
  });
});
