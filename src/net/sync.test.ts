import { describe, expect, it } from "vitest";
import { createRunState, stepSimulation } from "../game/simulation";
import type { PlayerInput } from "../game/types";
import { packSnapshot } from "./protocol";
import {
  applySnapshot,
  createCoopSyncState,
  recordLocalInput,
  shouldSendCoopInput,
  stepCoopInterpolation,
  stepCoopPrediction,
} from "./sync";

function mkInput(seq: number, moveX = 0, moveZ = 0, overrides: Partial<PlayerInput> = {}): PlayerInput {
  return {
    seq,
    moveX,
    moveZ,
    aimX: 10,
    aimZ: 0,
    fire: false,
    megaphone: false,
    dash: false,
    interact: false,
    ...overrides,
  };
}

describe("net/sync (Review Focus 5)", () => {
  it("ignores stale snapshots on the same stage and deterministically rebuilds 5x5 chunks with openedChestIds", () => {
    const serverState = createRunState(
      "sync-seed",
      [
        { id: "p1", name: "A", characterId: "sosoaca" },
        { id: "p2", name: "B", characterId: "vadim" },
      ],
      { pauseOnLevelUp: false },
    );
    const chestIds = Object.keys(serverState.chests);
    if (chestIds[0]) serverState.openedChestIds[chestIds[0]] = true;
    serverState.tick = 10;

    const clientState = createRunState("other", [{ id: "p1", name: "A" }], { pauseOnLevelUp: false });
    clientState.activeChunks = {};
    clientState.chests = {};
    const sync = createCoopSyncState();

    const snap10 = packSnapshot(serverState, "p1");
    const r1 = applySnapshot(clientState, sync, snap10, "p1");
    expect(r1.accepted).toBe(true);
    expect(r1.stageChanged).toBe(false);
    expect(Object.keys(clientState.activeChunks)).toHaveLength(25);
    expect(clientState.worldPlayerCount).toBe(2);
    if (chestIds[0]) expect(clientState.chests[chestIds[0]]?.opened).toBe(true);

    // Cached chunk reference preserved on next snapshot at same position
    const cachedOrigin = clientState.activeChunks["0,0"];
    serverState.tick = 9;
    expect(applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1").accepted).toBe(false);

    serverState.tick = 13;
    expect(applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1").accepted).toBe(true);
    expect(clientState.activeChunks["0,0"]).toBe(cachedOrigin);

    // Moving far unloads old origin chunk and keeps 25 chunks
    serverState.tick = 16;
    serverState.players.p1!.x = 320;
    serverState.players.p1!.z = 0;
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");
    expect(clientState.activeChunks["0,0"]).toBeUndefined();
    expect(Object.keys(clientState.activeChunks)).toHaveLength(25);
  });

  it("reconciles buffered inputs, smoothly blends errors < 3u, snaps >= 3u and on stage change", () => {
    const serverState = createRunState("rec-seed", [{ id: "p1", name: "A", characterId: "sosoaca" }], { pauseOnLevelUp: false });
    serverState.tick = 1;
    const clientState = createRunState("rec-seed", [{ id: "p1", name: "A", characterId: "sosoaca" }], { pauseOnLevelUp: false });
    const sync = createCoopSyncState();
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");

    const dt = 1 / 60;
    for (const seq of [1, 2, 3]) {
      const inp = mkInput(seq, 1, 0);
      recordLocalInput(sync, inp);
      stepCoopPrediction(clientState, sync, dt, "p1", inp);
    }
    expect(sync.pendingInputs).toHaveLength(3);

    // Server acks seq 1 with a slight 0.8u discrepancy -> keeps 2 & 3, smooth blend offset != 0
    serverState.tick = 4;
    serverState.players.p1!.lastInputSeq = 1;
    serverState.players.p1!.x = 0.95;
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");
    expect(sync.pendingInputs.map((i) => i.seq)).toEqual([2, 3]);
    const errBefore = Math.hypot(sync.errX, sync.errZ);
    expect(errBefore).toBeGreaterThan(0.1);
    expect(errBefore).toBeLessThan(3.0);

    stepCoopInterpolation(clientState, sync, 0.1, "p1");
    expect(Math.hypot(sync.errX, sync.errZ)).toBeLessThan(errBefore);

    // Large >= 3u discrepancy snaps immediately (errX/errZ = 0)
    serverState.tick = 7;
    serverState.players.p1!.lastInputSeq = 3;
    serverState.players.p1!.x = 12;
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");
    expect(sync.errX).toBe(0);
    expect(sync.errZ).toBe(0);
    expect(clientState.players.p1!.x).toBe(12);

    // Stage change clears pendingInputs and resets chunks
    recordLocalInput(sync, mkInput(4, 1, 0));
    serverState.stage = 2;
    serverState.seed = 99999;
    serverState.tick = 1;
    serverState.players.p1!.x = 0;
    serverState.players.p1!.pendingLevelUps = [[{ kind: "reserve" }]];
    const rStage = applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");
    expect(rStage.accepted).toBe(true);
    expect(rStage.stageChanged).toBe(true);
    expect(sync.pendingInputs).toHaveLength(0);
    expect(sync.errX).toBe(0);

    // Consuming a pending level-up triggers pendingDropped: true
    serverState.tick = 4;
    serverState.players.p1!.pendingLevelUps = [];
    const rDrop = applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");
    expect(rDrop.pendingDropped).toBe(true);
  });

  it("interpolates remote entities <= 8u, snaps > 8u, and extrapolates projectiles/mortars/fireballs", () => {
    const serverState = createRunState(
      "interp-seed",
      [
        { id: "p1", name: "A" },
        { id: "p2", name: "B" },
      ],
      { pauseOnLevelUp: false },
    );
    serverState.players.p2!.x = 2;
    serverState.players.p2!.z = 0;
    serverState.enemies.push({
      id: 1,
      kind: "reporter",
      x: 5,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 50,
      maxHp: 50,
      radius: 0.7,
      speed: 3,
      damage: 5,
      scale: 1,
      xpValue: 5,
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
    serverState.projectiles.push({
      id: 10,
      ownerId: "p1",
      kind: "nerf",
      x: 0,
      z: 0,
      vx: 20,
      vz: 10,
      damage: 10,
      radius: 0.3,
      life: 1,
      maxLife: 1,
      pierceLeft: 0,
      hitEnemyIds: [],
      homingTurnRate: 0,
      knockback: 2,
    });
    serverState.mortars.push({
      id: 11,
      ownerId: "p1",
      kind: "sarma",
      startX: 0,
      startZ: 0,
      targetX: 5,
      targetZ: 5,
      radius: 3,
      damage: 20,
      elapsed: 0.1,
      flightDuration: 0.8,
    });
    serverState.fireballs.push({
      id: 12,
      kind: "news",
      startX: 5,
      startZ: 0,
      targetX: 0,
      targetZ: 0,
      radius: 2,
      damage: 15,
      elapsed: 0.2,
      telegraphDuration: 0.6,
      flightDuration: 0.5,
      fromBoss: false,
    });
    serverState.tick = 1;

    const clientState = createRunState("interp-seed", [{ id: "p1", name: "A" }], { pauseOnLevelUp: false });
    const sync = createCoopSyncState();
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");

    // Small remote move (4u <= 8u) interpolates smoothly
    serverState.tick = 4;
    serverState.players.p2!.x = 6;
    serverState.enemies[0]!.x = 9;
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");
    expect(clientState.players.p2!.x).toBe(2);
    stepCoopInterpolation(clientState, sync, 0.05, "p1");
    expect(clientState.players.p2!.x).toBeGreaterThan(2.5);
    expect(clientState.players.p2!.x).toBeLessThan(6);
    expect(clientState.enemies[0]!.x).toBeGreaterThan(5.5);
    expect(clientState.enemies[0]!.x).toBeLessThan(9);
    expect(clientState.projectiles[0]!.x).toBeCloseTo(1.0, 2);
    expect(clientState.projectiles[0]!.z).toBeCloseTo(0.5, 2);
    expect(clientState.mortars[0]!.elapsed).toBeCloseTo(0.15, 3);
    expect(clientState.fireballs[0]!.elapsed).toBeCloseTo(0.25, 3);

    // Jump > 8u snaps immediately
    serverState.tick = 7;
    serverState.players.p2!.x = 30;
    serverState.enemies[0]!.x = 40;
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");
    expect(clientState.players.p2!.x).toBe(30);
    expect(clientState.enemies[0]!.x).toBe(40);
  });

  it("accepts same-tick phase/roster change snapshots while still rejecting stale same-tick or older snapshots", () => {
    const serverState = createRunState("phase-seed", [{ id: "p1", name: "A" }], { pauseOnLevelUp: false });
    serverState.tick = 10;
    const clientState = createRunState("phase-seed", [{ id: "p1", name: "A" }], { pauseOnLevelUp: false });
    const sync = createCoopSyncState();
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");

    // Identical tick & phase/roster rejected
    expect(applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1").accepted).toBe(false);
    // Same tick with phase change (e.g. disconnect-triggered defeat) accepted
    serverState.phase = "defeat";
    expect(applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1").accepted).toBe(true);
    expect(clientState.phase).toBe("defeat");
    // Strictly older tick still rejected even with different phase
    serverState.tick = 9;
    serverState.phase = "playing";
    expect(applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1").accepted).toBe(false);
  });

  it("treats interact as an immediate edge in shouldSendCoopInput and throttles identical steady inputs to 30 Hz", () => {
    const base = mkInput(1, 1, 0);
    expect(shouldSendCoopInput(null, base, 1)).toBe(true);
    expect(shouldSendCoopInput(base, mkInput(2, 1, 0), 1)).toBe(false);
    expect(shouldSendCoopInput(base, mkInput(3, 1, 0), 2)).toBe(true);
    expect(shouldSendCoopInput(base, mkInput(4, 1, 0, { interact: true }), 1)).toBe(true);
    expect(shouldSendCoopInput(mkInput(4, 1, 0, { interact: true }), mkInput(5, 1, 0, { interact: true }), 1)).toBe(true);
    expect(shouldSendCoopInput(base, mkInput(4, 1, 0, { bribeFor: "item:plic" }), 1)).toBe(true);
  });

  it("syncs and smoothly interpolates Iliescu sweepBeams between 20Hz snapshots", () => {
    const serverState = createRunState("beam-sync", [{ id: "p1", name: "A" }], { pauseOnLevelUp: false });
    serverState.tick = 10;
    serverState.sweepBeams.push({
      id: 501,
      ownerEnemyId: 1,
      x: 0,
      z: 0,
      angle: 0.5,
      angularSpeed: 1.2,
      armCount: 2,
      length: 15.5,
      halfWidth: 0.85,
      damage: 24,
      elapsed: 0.2,
      telegraphDuration: 0.75,
      activeDuration: 1.85,
      playerHitCooldowns: {},
    });

    const clientState = createRunState("beam-sync", [{ id: "p1", name: "A" }], { pauseOnLevelUp: false });
    const sync = createCoopSyncState();
    applySnapshot(clientState, sync, packSnapshot(serverState, "p1"), "p1");
    expect(clientState.sweepBeams).toHaveLength(1);

    // During telegraph (elapsed < 0.75): elapsed advances, angle stays fixed
    stepCoopInterpolation(clientState, sync, 0.1, "p1");
    expect(clientState.sweepBeams[0]!.elapsed).toBeCloseTo(0.3, 3);
    expect(clientState.sweepBeams[0]!.angle).toBeCloseTo(0.5, 3);

    // During active sweep (elapsed >= 0.75): both elapsed and angle advance smoothly
    clientState.sweepBeams[0]!.elapsed = 0.8;
    stepCoopInterpolation(clientState, sync, 0.1, "p1");
    expect(clientState.sweepBeams[0]!.elapsed).toBeCloseTo(0.9, 3);
    expect(clientState.sweepBeams[0]!.angle).toBeCloseTo(0.62, 3);
  });

  it("draws a chasing enemy where the server will have it once the local input arrives", () => {
    const server = createRunState("lead", [
      { id: "p1", name: "P1" },
      { id: "p2", name: "P2" },
    ]);
    for (let i = 0; i < 600 && server.enemies.length === 0; i++) stepSimulation(server, {}, 1 / 60);
    const foe = server.enemies[0]!;
    server.enemies = [foe];
    foe.x = 20;
    foe.z = 0;
    const client = createRunState("lead", [], { pauseOnLevelUp: false });
    const sync = createCoopSyncState();
    const speed = 6;
    const inFlight = 6; // ticks of input the server has not seen yet (100 ms)
    const input: PlayerInput = { seq: 0, moveX: 0, moveZ: 0, aimX: 0, aimZ: 5, fire: false, megaphone: false, dash: false, interact: false };
    applySnapshot(client, sync, packSnapshot(server, "p1"), "p1");
    for (let snap = 0; snap < 20; snap++) {
      foe.x -= speed * 0.05;
      server.tick += 3;
      server.players.p1!.lastInputSeq = snap * 3;
      applySnapshot(client, sync, packSnapshot(server, "p1"), "p1");
      sync.pendingInputs = Array.from({ length: inFlight }, (_, k) => ({ ...input, seq: snap * 3 + k + 1 }));
      for (let f = 0; f < 3; f++) stepCoopInterpolation(client, sync, 1 / 60, "p1");
    }
    const whenInputArrives = foe.x - (speed * inFlight) / 60;
    expect(Math.abs(client.enemies[0]!.x - whenInputArrives)).toBeLessThan(0.35);
  });

  it("predicts a sprint exactly like the server moves it, and tells the server at once", () => {
    const server = createRunState("sprint-sync", [{ id: "p1", name: "A" }], { pauseOnLevelUp: false });
    const client = createRunState("sprint-sync", [{ id: "p1", name: "A" }], { pauseOnLevelUp: false });
    const sync = createCoopSyncState();
    applySnapshot(client, sync, packSnapshot(server, "p1"), "p1");
    for (let i = 1; i <= 30; i++) {
      const input = mkInput(i, 1, 0.4, { sprint: i % 20 < 12 });
      server.enemies = [];
      stepSimulation(server, { p1: input }, 1 / 60);
      recordLocalInput(sync, input);
      stepCoopPrediction(client, sync, 1 / 60, "p1", input);
    }
    expect(client.players.p1!.x).toBeCloseTo(server.players.p1!.x, 5);
    expect(client.players.p1!.z).toBeCloseTo(server.players.p1!.z, 5);
    expect(client.players.p1!.sprintTimer).toBeCloseTo(server.players.p1!.sprintTimer, 5);
    expect(sync.pendingInputs.at(-1)!.sprint).toBe(true);
    expect(shouldSendCoopInput(mkInput(1, 1), mkInput(2, 1, 0, { sprint: true }), 0)).toBe(true);
  });
});
