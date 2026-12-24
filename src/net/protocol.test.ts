import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createRunState, spawnSquad, stepSimulation } from "../game/simulation";
import type { EnemyState } from "../game/types";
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

  it("carries platform, style meter and platform cards to the client", () => {
    const state = createRunState("net-platform", [{ id: "p1", name: "P1" }]);
    const p1 = state.players.p1!;
    expect(unpackSnapshotEntities(packSnapshot(state, "p1")).players.p1).toMatchObject({ platform: null, platformMeter: 0 });
    p1.platform = "fugar";
    p1.platformMeter = 0.456;
    p1.pendingLevelUps = [[{ kind: "platform", platformId: "baie" }]];
    const wire = JSON.parse(JSON.stringify(packSnapshot(state, "p1"))) as ReturnType<typeof packSnapshot>;
    expect(unpackSnapshotEntities(wire).players.p1).toMatchObject({
      platform: "fugar",
      platformMeter: 0.46,
      pendingLevelUps: [[{ kind: "platform", platformId: "baie" }]],
    });
  });

  it("carries a sprint, Băsescu's suspensions and Vadim's converts", () => {
    const state = createRunState("traits", [{ id: "p1", name: "A", characterId: "basescu" }]);
    for (let i = 0; i < 900 && state.enemies.length === 0; i++) stepSimulation(state, {}, 1 / 60);
    const p1 = state.players.p1!;
    p1.sprintTimer = 0.2;
    p1.suspendedTimer = 1.25;
    state.enemies[0]!.convincedTimer = 3.5;
    const back = unpackSnapshotEntities(packSnapshot(state, "p1"));
    expect(back.players.p1).toMatchObject({ sprintTimer: 0.2, suspensionsLeft: 2, suspendedTimer: 1.25 });
    expect(back.enemies[0]!.convincedTimer).toBe(3.5);
  });

  it("sends the story of the run only once it is over", () => {
    const state = createRunState("story", [{ id: "p1", name: "A" }]);
    Object.assign(state.players.p1!, { hurtBy: "bear", damageBy: { primary: 12.4, valiza: 7 } });
    expect(JSON.stringify(packSnapshot(state, "p1"))).not.toContain("bear");
    state.phase = "defeat";
    expect(unpackSnapshotEntities(packSnapshot(state, "p1")).players.p1).toMatchObject({ hurtBy: "bear", damageBy: { primary: 12, valiza: 7 } });
  });

  it("carries what the client needs to draw Iliescu's terms", () => {
    const state = createRunState("terms", [{ id: "p1", name: "A" }]);
    const boss = { ...state.teleporter, bossKind: "iliescu" as const, bossId: 7, clockTimer: 6.504, clocks: 3 };
    state.teleporter = boss;
    state.sweepBeams = [
      { id: 9, ownerEnemyId: 7, x: 1, z: 2, angle: 0.5, angularSpeed: 0.95, armCount: 3, length: 15.5, halfWidth: 0.85, damage: 20, elapsed: 1, telegraphDuration: 0.75, activeDuration: 2, playerHitCooldowns: {} },
    ];
    const snap = packSnapshot(state, "p1");
    expect(snap.teleporter).toMatchObject({ bossKind: "iliescu", clockTimer: 6.5, clocks: 3 });
    expect(unpackSnapshotEntities(snap).sweepBeams[0]!.armCount).toBe(3);
  });

  it("carries the city: the campaign, the thieves, and what each place gave", () => {
    const state = createRunState("oras", [{ id: "p1", name: "Alice" }, { id: "p2", name: "Bob" }], { pauseOnLevelUp: false });
    while (state.enemies.length === 0) {
      state.spawnAccumulator = 1;
      stepSimulation(state, {}, 1 / 60);
    }
    state.enemies[0]!.flee = true;
    const p1 = state.players.p1!;
    Object.assign(p1, { law: "plafon", pardon: true, visited: ["ordonanta", "cotroceni"], hold: 3.456, ride: { to: "berceni", left: 2.345 } });
    state.voted = ["victoria"];
    state.teleporter.files = [{ x: 1.234, z: 5.678, left: 2.5 }];
    Object.assign(state.places, {
      grill: 4.567,
      shells: { by: "p1", prize: 1, order: [2, 0, 1], swap: null, pace: 0.5, left: 0, picked: null, phase: "pick", timer: 5.4321 },
      train: { warn: 1.234, z: 20.555, dir: 1, to: 90, hit: [7], hitPlayers: ["p2"] },
    });
    const snapshot = JSON.parse(JSON.stringify(packSnapshot(state, "p1"))) as ReturnType<typeof packSnapshot>;
    const { players, enemies } = unpackSnapshotEntities(snapshot);
    expect(players.p1).toMatchObject({ law: "plafon", pardon: true, visited: ["ordonanta", "cotroceni"], ride: { to: "berceni" } });
    expect(players.p2).toMatchObject({ law: null, pardon: false, visited: [], ride: null });
    expect(enemies[0]!.flee).toBe(true);
    expect(snapshot.open).toEqual(state.open);
    expect(snapshot.voted).toEqual(["victoria"]);
    expect(snapshot.teleporter.files).toHaveLength(1);
    expect(snapshot.places.shells).toMatchObject({ by: "p1", phase: "pick" });
    // Who was already hit is the server's business
    expect(snapshot.places.train).toMatchObject({ dir: 1, hit: [], hitPlayers: [] });
  });

  it("carries what the envelope under the cards needs: bribes given, for this hand, and a flagrant", () => {
    const state = createRunState("spaga", [{ id: "p1", name: "Alice" }], { pauseOnLevelUp: false });
    const p = state.players.p1!;
    const plain = packSnapshot(state, "p1").players[0]!;
    expect([plain.br, plain.bi, plain.bc]).toEqual([undefined, undefined, undefined]);
    Object.assign(p, { bribes: 4, insisted: 2, caught: true });
    const { players } = unpackSnapshotEntities(JSON.parse(JSON.stringify(packSnapshot(state, "p1"))));
    expect(players.p1).toMatchObject({ bribes: 4, insisted: 2, caught: true });
  });

  it("carries the light of the reporter van, whoever is on air, and the orders of the court", () => {
    const state = createRunState("sefi", [{ id: "p1", name: "Alice" }], { pauseOnLevelUp: false });
    while (state.enemies.length < 2) {
      state.spawnAccumulator = 1;
      stepSimulation(state, {}, 1 / 60);
    }
    const [van, judge] = state.enemies as [(typeof state.enemies)[0], (typeof state.enemies)[0]];
    state.players.p1!.liveTimer = 1.234;
    van.van = { beam: 1.2345, antennas: 2, offAir: 0, nextSnap: 777, lastSeen: 1, side: -1, turnIn: 3, crewIn: 1, flashIn: 1 };
    judge.court = { rule: { kind: "bar", left: 1.239, total: 2.6, x: 12.345, z: -6.789 }, terms: 2, nextIn: 0, throwIn: 1, bag: ["out"], broken: ["p1"] };
    const wire = JSON.stringify(packSnapshot(state, "p1"));
    const { players, enemies } = unpackSnapshotEntities(JSON.parse(wire));
    expect(players.p1!.liveTimer).toBe(1.23);
    expect(enemies[0]!.van).toMatchObject({ beam: 1.23, antennas: 2, offAir: 0 });
    expect(enemies[0]!.court).toBeUndefined();
    expect(enemies[1]!.court).toMatchObject({ terms: 2, rule: { kind: "bar", left: 1.24, total: 2.6, x: 12.35, z: -6.79 } });
    // How close the next antenna is, and what the court will ask for next, stay on the server
    expect(wire).not.toContain("777");
  });

  it("tells the others what the crowd is up to, and costs nothing for those who do nothing", () => {
    const state = createRunState("crowd", [{ id: "p1", name: "A" }, { id: "p2", name: "B" }], { pauseOnLevelUp: false });
    spawnSquad(state, "anchor", 9, 0, []);
    spawnSquad(state, "agent", 9, 4, []);
    spawnSquad(state, "cameraman", 9, 8, []);
    const [host, agent, held] = state.enemies as [EnemyState, EnemyState, EnemyState];
    host.guard = host.maxHp * 0.35;
    host.windup = 0.4;
    agent.reading = true;
    held.heldBy = 77;
    const { enemies } = unpackSnapshotEntities(packSnapshot(state, "p1"));
    expect(enemies[0]!.guard! / enemies[0]!.maxHp).toBeCloseTo(0.35, 2);
    expect(enemies[0]!.windup).toBeCloseTo(0.4, 2);
    expect(enemies[1]).toMatchObject({ reading: true, guard: undefined, windup: 0 });
    expect(enemies[2]).toMatchObject({ heldBy: 77, reading: false });
    spawnSquad(state, "reporter", 5, 5, []);
    expect(Object.keys(packSnapshot(state, "p1").enemies.at(-1)!).sort()).toEqual(["hp", "id", "k", "mh", "r", "s", "x", "y", "z"]);
  });
});
