import { describe, expect, it } from "vitest";
import { MAX_LIVE_ENEMIES } from "./director";
import { isChoiceEligible } from "./items";
import {
  addPlayer,
  advanceStage,
  chestCostForPlayer,
  chooseUpgrade,
  createRunState,
  removePlayer,
  stepSimulation,
  xpNeededForLevel,
} from "./simulation";
import type { PlayerInput, RunState } from "./types";
import { generateChunk } from "./worldGen";

function idleInput(seq = 1, overrides: Partial<PlayerInput> = {}): PlayerInput {
  return {
    seq,
    moveX: 0,
    moveZ: 0,
    aimX: 10,
    aimZ: 0,
    fire: false,
    megaphone: false,
    dash: false,
    interact: false,
    ...overrides,
  };
}

describe("simulation", () => {
  it("moves, dashes with invulnerability, fires primary shots, and triggers Megafon shout AoE", () => {
    const state = createRunState("2026", [{ id: "p1", name: "Șoșoacă" }]);
    const p1 = state.players.p1!;
    expect(p1.characterId).toBe("sosoaca");
    expect(p1.hp).toBe(130);
    expect(p1.maxHp).toBe(130);
    expect(state.stage).toBe(1);
    expect(state.nextEliteAtSec).toBe(120);
    expect(state.groundZones).toEqual([]);

    const becaliRun = createRunState("2026", [{ id: "p1", name: "Gigi", characterId: "becali" }]);
    expect(becaliRun.players.p1!.characterId).toBe("becali");
    expect(becaliRun.players.p1!.hp).toBe(115);
    expect(becaliRun.players.p1!.maxHp).toBe(115);

    // Move + fire + dash
    const events1 = stepSimulation(state, { p1: idleInput(1, { moveX: 1, aimX: 15, fire: true, dash: true }) }, 1 / 60);
    expect(p1.x).toBeGreaterThan(0.2);
    expect(p1.dashTimer).toBeGreaterThan(0.25);
    expect(p1.invulnTimer).toBeGreaterThan(0.38);
    expect(state.projectiles.length).toBe(1);
    expect(events1.some((e) => e.kind === "sfx" && e.sound === "nerf")).toBe(true);
    expect(events1.some((e) => e.kind === "sfx" && e.sound === "slide")).toBe(true);

    // Spawn an enemy near player and trigger Megafon
    state.enemies.push({
      id: 9001,
      kind: "reporter",
      x: p1.x + 3.5,
      z: p1.z,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 80,
      maxHp: 80,
      radius: 0.72,
      speed: 4.6,
      damage: 9,
      scale: 0.85,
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
    const events2 = stepSimulation(state, { p1: idleInput(2, { megaphone: true }) }, 1 / 60);
    expect(events2.some((e) => e.kind === "sfx" && e.sound === "shout")).toBe(true);
    expect(events2.some((e) => e.kind === "shockwave")).toBe(true);
    expect(state.enemies[0]!.hp).toBeLessThan(80);
    expect(state.enemies[0]!.stunTimer).toBeGreaterThan(0.5);
    expect(Math.hypot(state.enemies[0]!.knockVx, state.enemies[0]!.knockVz)).toBeGreaterThan(5);
  });

  it("fires all 3 auto-weapons (bancomat, tornada, fluturi) when stacked", () => {
    const state = createRunState("auto-test", [{ id: "p1", name: "Șoșoacă" }]);
    const p1 = state.players.p1!;
    p1.items.bancomat = 1;
    p1.items.tornada = 2;
    p1.items.fluturi = 1;
    p1.bancomatCooldown = 0;
    p1.fluturiCooldown = 0;

    state.enemies.push({
      id: 9002,
      kind: "anchor",
      x: 6,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 300,
      maxHp: 300,
      radius: 1.05,
      speed: 3.3,
      damage: 18,
      scale: 1.35,
      xpValue: 35,
      goldValue: 12,
      knockbackResist: 0.5,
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

    stepSimulation(state, { p1: idleInput(1) }, 1 / 60);
    expect(state.tornadoes).toHaveLength(2);
    expect(state.projectiles.some((p) => p.kind === "coin")).toBe(true);
    expect(state.projectiles.some((p) => p.kind === "butterfly")).toBe(true);
  });

  it("fires all 5 new simultaneous politician weapons (plic, ordonanta, valiza, microfon, sarma)", () => {
    const state = createRunState("pol-weapons", [{ id: "p1", name: "Șoșoacă" }]);
    const p1 = state.players.p1!;
    p1.items.plic = 1;
    p1.items.ordonanta = 1;
    p1.items.valiza = 2; // 3 evenly spaced orbiting briefcases
    p1.items.microfon = 1;
    p1.items.sarma = 1;
    p1.plicCooldown = 0;
    p1.ordonantaCooldown = 0;
    p1.microfonCooldown = 0;
    p1.sarmaCooldown = 0;

    state.enemies.push({
      id: 9100,
      kind: "anchor",
      x: 3.4,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 400,
      maxHp: 400,
      radius: 1.05,
      speed: 3.3,
      damage: 18,
      scale: 1.35,
      xpValue: 35,
      goldValue: 12,
      knockbackResist: 0.5,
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

    const events = stepSimulation(state, { p1: idleInput(1, { aimX: 12, aimZ: 0 }) }, 1 / 60);
    // Directional: Plic (full pierce) + Ordonanta (3-sheet fan with knockback)
    const plic = state.projectiles.find((p) => p.kind === "plic");
    expect(plic).toBeDefined();
    expect(plic!.pierceLeft).toBeGreaterThanOrEqual(50);
    const ougs = state.projectiles.filter((p) => p.kind === "ordonanta");
    expect(ougs).toHaveLength(3);
    expect(ougs[0]!.knockback).toBeGreaterThan(5);
    // Orbital: 3 evenly spaced briefcases
    expect(state.briefcases).toHaveLength(3);
    // Auto-aim: Microfon instant sky beam + Sarma parabolic mortar
    expect(events.some((e) => e.kind === "beam")).toBe(true);
    expect(state.enemies[0]!.hp).toBeLessThan(400);
    expect(state.mortars).toHaveLength(1);

    // Step mortar to impact -> AoE explosion & damage
    const hpBeforeMortar = state.enemies[0]!.hp;
    for (let i = 0; i < 20; i++) {
      stepSimulation(state, { p1: idleInput(i + 2, { aimX: 12, aimZ: 0 }) }, 0.05);
    }
    expect(state.mortars).toHaveLength(0);
    expect(state.enemies[0]!.hp).toBeLessThan(hpBeforeMortar);
  });

  it("damages and pushes back nearby dragons with Coruptia (garlic-style aura)", () => {
    const state = createRunState("coruptia-test", [{ id: "p1", name: "Șoșoacă" }]);
    const p1 = state.players.p1!;
    p1.items.coruptia = 2;
    p1.coruptiaCooldown = 0;
    state.enemies.push({
      id: 9200,
      kind: "reporter",
      x: 2.6,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 100,
      maxHp: 100,
      radius: 0.72,
      speed: 4.6,
      damage: 9,
      scale: 0.85,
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
    stepSimulation(state, { p1: idleInput(1) }, 1 / 60);
    expect(state.enemies[0]!.hp).toBeLessThan(100);
    expect(state.enemies[0]!.knockVx).toBeGreaterThan(2);
  });

  it("pauses on Solo level-up and keeps running on Co-op non-blocking level-up", () => {
    const solo = createRunState("lvl-solo", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: true });
    solo.drops.push({ id: 500, kind: "xp", x: 0.5, z: 0, value: xpNeededForLevel(1) + 5, age: 0 });
    stepSimulation(solo, { p1: idleInput(1) }, 1 / 60);
    expect(solo.teamLevel).toBe(2);
    expect(solo.phase).toBe("levelup");
    expect(solo.players.p1!.pendingLevelUps).toHaveLength(1);
    const chosen = solo.players.p1!.pendingLevelUps[0]![0]!;
    expect(chosen.kind).toBe("item");
    expect(chooseUpgrade(solo, "p1", 0)).toBe(true);
    if (chosen.kind === "item") expect(solo.players.p1!.items[chosen.itemId]).toBe(1);
    expect(solo.phase).toBe("playing");

    const coop = createRunState(
      "lvl-coop",
      [
        { id: "p1", name: "P1" },
        { id: "p2", name: "P2" },
      ],
      { pauseOnLevelUp: false },
    );
    coop.drops.push({ id: 501, kind: "xp", x: 0.5, z: 0, value: xpNeededForLevel(1) + 5, age: 0 });
    stepSimulation(coop, { p1: idleInput(1), p2: idleInput(1) }, 1 / 60);
    expect(coop.teamLevel).toBe(2);
    expect(coop.phase).toBe("playing");
    expect(coop.players.p1!.pendingLevelUps).toHaveLength(1);
    expect(coop.players.p2!.pendingLevelUps).toHaveLength(1);
  });

  it("tracks chest cost per player and never respawns opened chests when revisiting a chunk", () => {
    const state = createRunState("chests", [
      { id: "p1", name: "P1" },
      { id: "p2", name: "P2" },
    ]);
    const p1 = state.players.p1!;
    const p2 = state.players.p2!;
    const starterChest = state.chests["0:0:0"]!;
    expect(starterChest).toBeDefined();
    expect(chestCostForPlayer(p1)).toBe(25);

    p1.gold = 100;
    p1.x = starterChest.x;
    p1.z = starterChest.z;
    const ev = stepSimulation(state, { p1: idleInput(1, { interact: true }), p2: idleInput(1) }, 1 / 60);
    expect(ev.some((e) => e.kind === "chestOpened" && e.chestId === "0:0:0")).toBe(true);
    expect(p1.gold).toBe(75);
    expect(chestCostForPlayer(p1)).toBe(40);
    expect(chestCostForPlayer(p2)).toBe(25);
    expect(state.openedChestIds["0:0:0"]).toBe(true);

    // Move both players 4 chunks away (unloads chunk 0,0) and come back
    p1.x = 140;
    p2.x = 140;
    stepSimulation(state, { p1: idleInput(2), p2: idleInput(2) }, 1 / 60);
    expect(state.activeChunks["0,0"]).toBeUndefined();

    p1.x = 0;
    p2.x = 0;
    stepSimulation(state, { p1: idleInput(3), p2: idleInput(3) }, 1 / 60);
    expect(state.activeChunks["0,0"]).toBeDefined();
    expect(state.chests["0:0:0"]!.opened).toBe(true);
  });

  it("enforces Teleporter co-op warp and requires BOTH Boss dead and 100% charge for Victory", () => {
    const state = createRunState("tp-win", [
      { id: "p1", name: "P1" },
      { id: "p2", name: "P2" },
    ]);
    const tp = state.teleporter;
    const p1 = state.players.p1!;
    const p2 = state.players.p2!;
    p1.x = tp.x + 2.5;
    p1.z = tp.z;
    p2.x = 0;
    p2.z = 0; // far away (> 22 u)

    const ev = stepSimulation(state, { p1: idleInput(1, { interact: true }), p2: idleInput(1) }, 1 / 60);
    expect(state.teleporter.activated).toBe(true);
    expect(ev.some((e) => e.kind === "bossSpawned")).toBe(true);
    const boss = state.enemies.find((e) => e.kind === "mediaBoss");
    expect(boss).toBeDefined();
    // Distant teammate warped near dome edge with 1.5 s invuln
    expect(Math.hypot(p2.x - tp.x, p2.z - tp.z)).toBeLessThan(16);
    expect(p2.invulnTimer).toBeGreaterThanOrEqual(1.4);

    // Kill boss with Megafon while charge < 100%: must NOT win yet
    boss!.hp = 10;
    boss!.x = p1.x + 2;
    boss!.z = p1.z;
    stepSimulation(state, { p1: idleInput(2, { megaphone: true }), p2: idleInput(2) }, 1 / 60);
    expect(state.teleporter.bossDefeated).toBe(true);
    expect(state.phase).toBe("playing");

    // Charge to 100% with boss dead on Stage 1 -> stageclear!
    state.teleporter.charge = 0.999;
    stepSimulation(state, { p1: idleInput(3), p2: idleInput(3) }, 0.05);
    expect(state.teleporter.charge).toBe(1);
    expect(state.phase).toBe("stageclear");
  });

  it("does NOT trigger Victory at 100% charge while Boss is still alive", () => {
    const state = createRunState("tp-boss-alive", [{ id: "p1", name: "P1" }]);
    const tp = state.teleporter;
    state.players.p1!.x = tp.x + 2.5;
    state.players.p1!.z = tp.z;
    stepSimulation(state, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    state.teleporter.charge = 0.999;
    stepSimulation(state, { p1: idleInput(2) }, 0.05);
    expect(state.teleporter.charge).toBe(1);
    expect(state.phase).toBe("playing");
  });

  it("handles Co-op downed/revive, disconnect removal, and Solo immediate defeat", () => {
    const coop = createRunState("revive", [
      { id: "p1", name: "P1" },
      { id: "p2", name: "P2" },
    ]);
    const p1 = coop.players.p1!;
    const p2 = coop.players.p2!;
    p1.hp = 1;
    p1.invulnTimer = 0;
    p1.x = 0;
    p1.z = 0;
    p2.x = 1.5;
    p2.z = 0;

    // Enemy hits p1 -> downed, not defeat
    coop.enemies.push({
      id: 777,
      kind: "reporter",
      x: 0.2,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 40,
      maxHp: 40,
      radius: 0.72,
      speed: 4.6,
      damage: 20,
      scale: 0.85,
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
    stepSimulation(coop, { p1: idleInput(1), p2: idleInput(1) }, 1 / 60);
    expect(p1.status).toBe("downed");
    expect(coop.phase).toBe("playing");

    // Clear enemy and let p2 stand next to p1 for 3.1s -> revives at 50% HP
    coop.enemies.length = 0;
    for (let i = 0; i < 65; i++) {
      stepSimulation(coop, { p1: idleInput(i + 2), p2: idleInput(i + 2) }, 0.05);
    }
    expect(p1.status).toBe("alive");
    expect(p1.hp).toBeGreaterThanOrEqual(50);
    expect(p1.invulnTimer).toBeGreaterThan(1.5);

    // Add & remove player cleanly; if only remaining player is downed -> defeat
    const p3 = addPlayer(coop, "p3", "P3");
    expect(p3?.slot).toBe(2);
    removePlayer(coop, "p3");
    expect(coop.players.p3).toBeUndefined();
    p1.status = "downed";
    p1.hp = 0;
    removePlayer(coop, "p2");
    expect(coop.phase).toBe("defeat");

    // Solo immediate defeat at 0 HP
    const solo: RunState = createRunState("solo-defeat", [{ id: "p1", name: "P1" }]);
    solo.players.p1!.hp = 1;
    solo.players.p1!.invulnTimer = 0;
    solo.enemies.push({
      id: 778,
      kind: "reporter",
      x: 0.2,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 40,
      maxHp: 40,
      radius: 0.72,
      speed: 4.6,
      damage: 20,
      scale: 0.85,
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
    stepSimulation(solo, { p1: idleInput(1) }, 1 / 60);
    expect(solo.phase).toBe("defeat");
  });

  it("never exceeds MAX_LIVE_ENEMIES over an extended run", () => {
    const state = createRunState("stress", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: false });
    state.players.p1!.hp = 99999;
    state.players.p1!.maxHp = 99999;
    state.elapsed = 240; // HAOS tier
    for (let i = 0; i < 400; i++) {
      stepSimulation(state, { p1: idleInput(i + 1) }, 0.05);
      expect(state.enemies.length).toBeLessThanOrEqual(MAX_LIVE_ENEMIES);
    }
    expect(state.enemies.length).toBeGreaterThan(20);
  });

  it("caps addPlayer at 4 and unblocks levelup phase when removing the last pending player", () => {
    const state = createRunState(
      "coop-cap",
      [
        { id: "p1", name: "P1" },
        { id: "p2", name: "P2" },
      ],
      { pauseOnLevelUp: true },
    );
    expect(addPlayer(state, "p3", "P3")?.slot).toBe(2);
    expect(addPlayer(state, "p4", "P4")?.slot).toBe(3);
    expect(addPlayer(state, "p5", "P5")).toBeNull();
    expect(state.playerOrder).toHaveLength(4);

    state.phase = "levelup";
    state.players.p1!.pendingLevelUps = [
      [
        { kind: "item", itemId: "cadenta" },
        { kind: "item", itemId: "pierce" },
        { kind: "item", itemId: "viteza" },
      ],
    ];
    state.players.p2!.pendingLevelUps = [];
    state.players.p3!.pendingLevelUps = [];
    state.players.p4!.pendingLevelUps = [];
    removePlayer(state, "p1");
    expect(state.phase).toBe("playing");
  });

  it("queues all earned level-ups on a multi-level XP drop in Solo pauseOnLevelUp mode", () => {
    const state = createRunState("multi-xp", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: true });
    const hugeXp = xpNeededForLevel(1) + xpNeededForLevel(2) + 10;
    state.drops.push({ id: 888, kind: "xp", x: 0.2, z: 0, value: hugeXp, age: 0 });
    stepSimulation(state, { p1: idleInput(1) }, 1 / 60);
    expect(state.teamLevel).toBe(3);
    expect(state.phase).toBe("levelup");
    expect(state.players.p1!.pendingLevelUps).toHaveLength(2);
    expect(chooseUpgrade(state, "p1", 0)).toBe(true);
    expect(state.phase).toBe("levelup");
    expect(chooseUpgrade(state, "p1", 1)).toBe(true);
    expect(state.phase).toBe("playing");
  });

  it("never spawns Boss-summoned adds inside solid colliders", () => {
    const state = createRunState("boss-adds-col", [{ id: "p1", name: "P1" }]);
    const tp = state.teleporter;
    const p1 = state.players.p1!;
    p1.x = tp.x + 2.5;
    p1.z = tp.z;
    p1.invulnTimer = 5;
    stepSimulation(state, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const boss = state.enemies.find((e) => e.kind === "mediaBoss")!;
    // Position boss exactly 4.5 u from the center monolith (r=1.4) so raw summon ring intersects it
    boss.x = tp.x + 4.5;
    boss.z = tp.z;
    boss.bossPhaseTimer = 0.001;
    boss.bossPatternIndex = 2; // summon pattern
    state.elapsed = 0; // cos(0)*4.5, cos(pi)*4.5 -> lands right on tp.x!
    stepSimulation(state, { p1: idleInput(2) }, 1 / 60);
    const adds = state.enemies.filter((e) => e.kind !== "mediaBoss");
    expect(adds.length).toBeGreaterThanOrEqual(4);
    for (const add of adds) {
      expect(Math.hypot(add.x - tp.x, add.z - tp.z)).toBeGreaterThanOrEqual(1.4 + add.radius - 0.05);
    }
  });

  it("re-rolls stale queued level-ups after filling the 4th weapon slot and handles maxed reserve grants", () => {
    const state = createRunState("stale-q", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: true });
    const p1 = state.players.p1!;
    p1.items.plic = 1;
    p1.items.valiza = 1;
    p1.items.coruptia = 1;
    state.phase = "levelup";
    p1.pendingLevelUps = [
      [
        { kind: "item", itemId: "sarma" },
        { kind: "item", itemId: "tornada" },
        { kind: "item", itemId: "cadenta" },
      ],
      [
        { kind: "item", itemId: "bancomat" },
        { kind: "item", itemId: "fluturi" },
        { kind: "item", itemId: "microfon" },
      ],
    ];
    expect(chooseUpgrade(state, "p1", 0)).toBe(true); // picks sarma (4th weapon)
    expect(p1.pendingLevelUps).toHaveLength(1);
    for (const c of p1.pendingLevelUps[0]!) {
      expect(isChoiceEligible(p1, c)).toBe(true);
    }

    // Maxed player reserve grant + chest open
    const maxState = createRunState("max-res", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: true });
    const mp = maxState.players.p1!;
    mp.items.plic = 5;
    mp.items.valiza = 5;
    mp.items.coruptia = 5;
    mp.items.sarma = 5;
    mp.items.cadenta = 5;
    mp.items.pierce = 5;
    mp.items.viteza = 5;
    mp.items.vitalitate = 5;
    mp.synergies = ["mita_sistemica", "scutul_privilegiatilor"];
    mp.hp = 80;
    mp.gold = 100;
    maxState.phase = "levelup";
    mp.pendingLevelUps = [[{ kind: "reserve" }]];
    expect(chooseUpgrade(maxState, "p1", 0)).toBe(true);
    expect(maxState.phase).toBe("playing");
    expect(mp.bonusMaxHp).toBe(5);
    expect(mp.gold).toBe(135);
    expect(mp.hp).toBe(120);

    const chest = maxState.chests["0:0:0"]!;
    mp.x = chest.x;
    mp.z = chest.z;
    stepSimulation(maxState, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    expect(chest.opened).toBe(true);
    expect(mp.bonusMaxHp).toBe(10);
    expect(mp.gold).toBe(135 - 25 + 35);
  });

  it("fires character-specific primaries, enforces Nokia anti-stunlock, damageTakenMult, and Becali gold/splash", () => {
    const mkEnemy = (id: number, kind: "reporter" | "mediaBoss" | "editor", x: number, hp = 500, damage = 20) => ({
      id,
      kind,
      x,
      z: 0,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp,
      maxHp: hp,
      radius: kind === "mediaBoss" ? 1.45 : 0.72,
      speed: 0,
      damage,
      scale: 1,
      xpValue: 10,
      goldValue: 10,
      knockbackResist: kind === "mediaBoss" ? 0.8 : 0,
      ignoreLow: kind === "mediaBoss",
      stunTimer: 0,
      primaryStunCooldown: 0,
      slowTimer: 0,
      slowFactor: 0,
      corruptedTimer: 0,
      hitFlashTimer: 0,
      attackCooldown: 99,
      fuseTimer: 0,
      fuseDuration: 0.52,
      bossPhase: 1 as const,
      phaseTransitionTimer: 0,
      calloutTimer: 0,
      bossPhaseTimer: 99,
      bossChargeTimer: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 0,
      bossChargeTelegraph: 0,
      bossPatternIndex: 0,
    });

    // Primary projectile kinds & Băsescu innate pierce
    for (const [cid, kind, pierce] of [
      ["sosoaca", "muzzle", 0],
      ["vadim", "nokia", 0],
      ["basescu", "whiskey", 1],
      ["becali", "cross", 0],
    ] as const) {
      const s = createRunState("prim", [{ id: "p1", name: cid, characterId: cid }]);
      stepSimulation(s, { p1: idleInput(1, { aimX: 20, aimZ: 0, fire: true }) }, 1 / 60);
      expect(s.projectiles[0]!.kind).toBe(kind);
      expect(s.projectiles[0]!.pierceLeft).toBe(pierce);
    }

    // Vadim Nokia stuns forest once (~0.2s), respects 0.9s cooldown, and NEVER stuns bosses (Review Focus 5)
    const vad = createRunState("vad-stun", [{ id: "p1", name: "V", characterId: "vadim" }]);
    const vp = vad.players.p1!;
    vp.invulnTimer = 10;
    const mob = mkEnemy(10, "reporter", 1.8, 500, 1);
    const boss = mkEnemy(11, "mediaBoss", -2.2, 5000, 1);
    vad.enemies.push(mob, boss);
    for (let i = 0; i < 3; i++) stepSimulation(vad, { p1: idleInput(i + 1, { aimX: 10, aimZ: 0, fire: i === 0 }) }, 1 / 60);
    expect(mob.hp).toBeLessThan(500);
    expect(mob.stunTimer).toBeGreaterThan(0.12);
    expect(mob.stunTimer).toBeLessThanOrEqual(0.2);
    expect(mob.primaryStunCooldown).toBeGreaterThan(0.8);
    mob.stunTimer = 0;
    mob.x = 1.8;
    const hpAfterFirst = mob.hp;
    vp.fireCooldown = 0;
    for (let i = 0; i < 3; i++) stepSimulation(vad, { p1: idleInput(i + 4, { aimX: 10, aimZ: 0, fire: i === 0 }) }, 1 / 60);
    expect(mob.hp).toBeLessThan(hpAfterFirst);
    expect(mob.stunTimer).toBe(0); // blocked by primaryStunCooldown
    vp.fireCooldown = 0;
    for (let i = 0; i < 4; i++) stepSimulation(vad, { p1: idleInput(i + 7, { aimX: -10, aimZ: 0, fire: i === 0 }) }, 1 / 60);
    expect(boss.hp).toBeLessThan(5000);
    expect(boss.stunTimer).toBe(0); // boss immune to primary stun

    // Becali mini-splash damages neighbour within 1.8 u & kill bounty gets 1.2x gold
    const bec = createRunState("bec-hit", [{ id: "p1", name: "G", characterId: "becali" }]);
    bec.players.p1!.invulnTimer = 10;
    const primaryTarget = mkEnemy(20, "reporter", 1.8, 10, 1);
    const neighbour = mkEnemy(21, "reporter", 3.0, 200, 1);
    bec.enemies.push(primaryTarget, neighbour);
    for (let i = 0; i < 3; i++) stepSimulation(bec, { p1: idleInput(i + 1, { aimX: 10, aimZ: 0, fire: i === 0 }) }, 1 / 60);
    expect(neighbour.hp).toBeLessThan(200);
    expect(bec.players.p1!.gold).toBe(12); // round(10 * 1.2)

    // damageTakenMult: contact 20 -> Șoșoacă loses 18 (130->112), Băsescu loses 20 (90->70)
    const soso = createRunState("dmg-s", [{ id: "p1", name: "S", characterId: "sosoaca" }]);
    soso.players.p1!.invulnTimer = 0;
    soso.enemies.push(mkEnemy(30, "reporter", 0.3, 100, 20));
    stepSimulation(soso, { p1: idleInput(1) }, 1 / 60);
    expect(soso.players.p1!.hp).toBe(112);

    const bas = createRunState("dmg-b", [{ id: "p1", name: "B", characterId: "basescu" }]);
    bas.players.p1!.invulnTimer = 0;
    bas.enemies.push(mkEnemy(31, "reporter", 0.3, 100, 20));
    stepSimulation(bas, { p1: idleInput(1) }, 1 / 60);
    expect(bas.players.p1!.hp).toBe(70);
  });

  it("executes all 4 character Specials and applies megafon Lv 5 cooldown", () => {
    const mk = (id: number, x: number, z = 0) => ({
      id,
      kind: "reporter" as const,
      x,
      z,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp: 400,
      maxHp: 400,
      radius: 0.72,
      speed: 0,
      damage: 1,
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
      attackCooldown: 99,
      fuseTimer: 0,
      fuseDuration: 0.52,
      bossPhase: 1 as const,
      phaseTransitionTimer: 0,
      calloutTimer: 0,
      bossPhaseTimer: 99,
      bossChargeTimer: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 0,
      bossChargeTelegraph: 0,
      bossPatternIndex: 0,
    });

    // 1. Șoșoacă heals ally inside radius by 14, not outside
    const soso = createRunState("sp-soso", [
      { id: "p1", name: "S", characterId: "sosoaca" },
      { id: "p2", name: "Near" },
      { id: "p3", name: "Far" },
    ]);
    soso.players.p1!.hp = 80;
    soso.players.p2!.x = 3;
    soso.players.p2!.hp = 80;
    soso.players.p3!.x = 25;
    soso.players.p3!.hp = 80;
    soso.players.p1!.items.megafon = 5;
    stepSimulation(soso, { p1: idleInput(1, { megaphone: true }), p2: idleInput(1), p3: idleInput(1) }, 1 / 60);
    // Lv 3 gives 1.25x heal -> round/add 17.5; check >= 97 and far untouched
    expect(soso.players.p2!.hp).toBeGreaterThan(96);
    expect(soso.players.p3!.hp).toBeLessThan(82);
    expect(soso.players.p1!.megaphoneCooldown).toBeCloseTo(6.5 * 0.42, 2);

    // 2. Vadim cone hits ahead, misses behind
    const vad = createRunState("sp-vad", [{ id: "p1", name: "V", characterId: "vadim" }]);
    const front = mk(1, 6, 0);
    const back = mk(2, -6, 0);
    vad.enemies.push(front, back);
    const vev = stepSimulation(vad, { p1: idleInput(1, { aimX: 20, aimZ: 0, megaphone: true }) }, 1 / 60);
    expect(vev.some((e) => e.kind === "cone")).toBe(true);
    expect(front.hp).toBeLessThan(400);
    expect(back.hp).toBe(400);

    // 3. Becali pulls XP drop within 16 u and creates 1 holy zone
    const bec = createRunState("sp-bec", [{ id: "p1", name: "G", characterId: "becali" }]);
    bec.drops.push({ id: 50, kind: "xp", x: 10, z: 0, value: 10, age: 0 });
    stepSimulation(bec, { p1: idleInput(1, { megaphone: true }) }, 1 / 60);
    expect(bec.groundZones.some((z) => z.kind === "holy")).toBe(true);
    expect(bec.drops.length === 0 || bec.drops[0]!.x < 9).toBe(true);

    // 4. Băsescu launches whiskey mortar -> after 0.52s spawns whiskey zone & slows enemy inside
    const bas = createRunState("sp-bas", [{ id: "p1", name: "B", characterId: "basescu" }]);
    const target = mk(3, 8, 0);
    bas.enemies.push(target);
    stepSimulation(bas, { p1: idleInput(1, { aimX: 8, aimZ: 0, megaphone: true }) }, 1 / 60);
    expect(bas.mortars).toHaveLength(1);
    expect(bas.mortars[0]!.kind).toBe("whiskey");
    for (let i = 0; i < 16; i++) stepSimulation(bas, { p1: idleInput(i + 2) }, 0.05);
    expect(bas.groundZones.some((z) => z.kind === "whiskey")).toBe(true);
    expect(target.slowTimer).toBeGreaterThan(0);
    expect(target.slowFactor).toBeCloseTo(0.55, 2);
  });

  it("activates all 6 Duo Synergy effects only when the synergy is owned", () => {
    const mk = (id: number, x: number, z = 0, hp = 400) => ({
      id,
      kind: "reporter" as const,
      x,
      z,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp,
      maxHp: hp,
      radius: 0.72,
      speed: 0,
      damage: 1,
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
      attackCooldown: 99,
      fuseTimer: 0,
      fuseDuration: 0.52,
      bossPhase: 1 as const,
      phaseTransitionTimer: 0,
      calloutTimer: 0,
      bossPhaseTimer: 99,
      bossChargeTimer: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 0,
      bossChargeTelegraph: 0,
      bossPatternIndex: 0,
    });

    // 1. mita_sistemica: plic hitting corrupted enemy spawns toxic zone
    for (const owned of [false, true]) {
      const s = createRunState("syn-mita", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.coruptia = 2;
      p.items.plic = 2;
      if (owned) p.synergies.push("mita_sistemica");
      p.coruptiaCooldown = 99;
      p.plicCooldown = 0;
      const e = mk(1, 2.0, 0, 500);
      e.corruptedTimer = 0.6;
      s.enemies.push(e);
      for (let i = 0; i < 4; i++) stepSimulation(s, { p1: idleInput(i + 1, { aimX: 10, aimZ: 0 }) }, 1 / 60);
      expect(s.groundZones.some((z) => z.kind === "toxic")).toBe(owned);
    }

    // 2. breaking_news: 3rd ordonanta cast emits 2 microfon beams
    for (const owned of [false, true]) {
      const s = createRunState("syn-bn", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.ordonanta = 2;
      p.items.microfon = 2;
      if (owned) p.synergies.push("breaking_news");
      p.microfonCooldown = 99;
      p.ordonantaCooldown = 0;
      p.ordonantaCastCount = 2;
      s.enemies.push(mk(1, 6, 0, 500), mk(2, 7, 1, 500));
      const ev = stepSimulation(s, { p1: idleInput(1, { aimX: 10, aimZ: 0 }) }, 1 / 60);
      expect(ev.filter((e) => e.kind === "beam").length).toBe(owned ? 2 : 0);
    }

    // 3. cont_offshore: valiza hit launches a homing coin
    for (const owned of [false, true]) {
      const s = createRunState("syn-off", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.valiza = 2;
      p.items.bancomat = 2;
      if (owned) p.synergies.push("cont_offshore");
      p.bancomatCooldown = 99;
      s.enemies.push(mk(1, 3.35, 0, 500), mk(2, 10, 0, 500));
      stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
      expect(s.projectiles.some((pr) => pr.kind === "coin")).toBe(owned);
    }

    // 4. furtuna_electorala: tornado releases 2 butterflies when furtunaCooldown hits 0
    for (const owned of [false, true]) {
      const s = createRunState("syn-furt", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.tornada = 2;
      p.items.fluturi = 2;
      if (owned) p.synergies.push("furtuna_electorala");
      p.fluturiCooldown = 99;
      p.furtunaCooldown = 0.001;
      s.enemies.push(mk(1, 10, 0, 500));
      stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
      expect(s.projectiles.filter((pr) => pr.kind === "butterfly").length).toBe(owned ? 4 : 0); // 2 tornadoes * 2
    }

    // 5. banchet_de_criza: sarma mortar spawns with 1.35x radius & detonates 3 secondary bursts
    for (const owned of [false, true]) {
      const s = createRunState("syn-banc", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.sarma = 2; // base r = 3.6
      p.items.explosive = 2;
      if (owned) p.synergies.push("banchet_de_criza");
      p.sarmaCooldown = 0;
      const center = mk(1, 0, 0, 5000);
      const outer = mk(2, 4.9, 0, 500);
      s.enemies.push(center, outer);
      stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
      expect(s.mortars).toHaveLength(1);
      const expectedR = owned ? 3.6 * 1.35 : 3.6;
      expect(s.mortars[0]!.radius).toBeCloseTo(expectedR, 4);
      s.mortars[0]!.elapsed = s.mortars[0]!.flightDuration - 0.01;
      const ev = stepSimulation(s, { p1: idleInput(2) }, 0.02);
      expect(ev.filter((e) => e.kind === "shockwave").length).toBe(owned ? 4 : 1);
      expect(outer.hp < 500).toBe(owned);
    }

    // 6. scutul_privilegiatilor: kills inside coruptia heal +2 HP capped at 6 HP/s
    for (const owned of [false, true]) {
      const s = createRunState("syn-scut", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.coruptia = 2;
      p.items.vitalitate = 2;
      if (owned) p.synergies.push("scutul_privilegiatilor");
      p.hp = 50;
      p.coruptiaCooldown = 0;
      p.coruptiaHealBudget = 6;
      for (let k = 0; k < 10; k++) {
        s.enemies.push(mk(10 + k, 2.0, (k - 5) * 0.1, 1));
      }
      stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
      if (owned) {
        expect(p.hp).toBeGreaterThanOrEqual(55.5);
        expect(p.hp).toBeLessThanOrEqual(56.5);
      } else {
        expect(p.hp).toBeLessThan(51);
      }
    }
  });

  it("spawns stage bosses, triggers Iliescu Phase 2 revival without victory, and runs iceBoss slowing nova", () => {
    // Stage 2 -> iceBoss + chilling nova
    const s2 = createRunState("st2-boss", [{ id: "p1", name: "P1" }]);
    s2.stage = 2;
    const p2 = s2.players.p1!;
    p2.x = s2.teleporter.x + 2.5;
    p2.z = s2.teleporter.z;
    p2.invulnTimer = 0;
    stepSimulation(s2, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const ice = s2.enemies.find((e) => e.kind === "justiceBoss");
    expect(ice).toBeDefined();
    ice!.bossPatternIndex = 1;
    ice!.bossPhaseTimer = 0.001;
    ice!.x = p2.x + 3;
    ice!.z = p2.z;
    stepSimulation(s2, { p1: idleInput(2) }, 1 / 60);
    const nova = s2.fireballs.find((f) => f.kind === "gavel" && f.flightDuration === 0);
    expect(nova).toBeDefined();
    expect(nova!.radius).toBeCloseTo(8.5, 2);
    // Let nova detonate on player -> slowFactor 0.35
    for (let i = 0; i < 16; i++) stepSimulation(s2, { p1: idleInput(i + 3) }, 0.05);
    expect(p2.slowTimer).toBeGreaterThan(0);
    expect(p2.slowFactor).toBeCloseTo(0.35, 2);

    // Stage 3 -> iliescu Phase 1 <= 50% HP transitions to Phase 2 without skipping on burst damage
    const s3 = createRunState("st3-boss", [{ id: "p1", name: "P1" }]);
    s3.stage = 3;
    s3.teleporter.charge = 1;
    const p3 = s3.players.p1!;
    p3.x = s3.teleporter.x + 2.5;
    p3.z = s3.teleporter.z;
    p3.invulnTimer = 10;
    stepSimulation(s3, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const il = s3.enemies.find((e) => e.kind === "iliescu")!;
    expect(il).toBeDefined();
    expect(il.bossPhase).toBe(1);
    expect(il.calloutTimer).toBeGreaterThan(2.0);
    // Drop from just above 50% HP past 0 (burst) -> clamps >= 1 HP and enters Phase 2!
    il.hp = 5;
    il.x = p3.x + 2;
    il.z = p3.z;
    const revEv = stepSimulation(s3, { p1: idleInput(2, { megaphone: true }) }, 1 / 60);
    expect(revEv.some((e) => e.kind === "sfx" && e.sound === "iliescu")).toBe(true);
    expect(il.bossPhase).toBe(2);
    expect(il.hp).toBeGreaterThanOrEqual(1);
    expect(il.phaseTransitionTimer).toBeGreaterThan(1.0);
    expect(s3.teleporter.bossDefeated).toBe(false);
    expect(s3.phase).toBe("playing");

    // Invulnerable while transitioning
    const p2Hp = il.hp;
    p3.megaphoneCooldown = 0;
    stepSimulation(s3, { p1: idleInput(3, { megaphone: true }) }, 1 / 60);
    expect(il.hp).toBe(p2Hp);

    // Kill in Phase 2 -> bossDefeated true
    il.phaseTransitionTimer = 0;
    il.hp = 5;
    il.x = p3.x + 2;
    il.z = p3.z;
    p3.megaphoneCooldown = 0;
    stepSimulation(s3, { p1: idleInput(4, { megaphone: true }) }, 1 / 60);
    expect(s3.teleporter.bossDefeated).toBe(true);
  });

  it("handles stageclear vs victory across stages 1/3/4/6 and preserves build in advanceStage", () => {
    for (const [stage, expected] of [
      [1, "stageclear"],
      [2, "stageclear"],
      [3, "victory"],
      [4, "stageclear"],
      [6, "victory"],
    ] as const) {
      const s = createRunState("st-end", [{ id: "p1", name: "P1" }]);
      s.stage = stage;
      s.teleporter.activated = true;
      s.teleporter.bossDefeated = true;
      s.teleporter.charge = 1;
      stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
      expect(s.phase).toBe(expected);
    }

    // Review Focus 4: advanceStage keeps build, revives downed, clears transients, pushes bonus pick
    const s = createRunState(
      "adv-test",
      [
        { id: "p1", name: "P1", characterId: "vadim" },
        { id: "p2", name: "P2", characterId: "becali" },
      ],
      { pauseOnLevelUp: true },
    );
    expect(advanceStage(s)).toEqual([]); // no-op while playing
    const p1 = s.players.p1!;
    const p2 = s.players.p2!;
    p1.items.coruptia = 3;
    p1.items.plic = 2;
    p1.synergies = ["mita_sistemica"];
    p1.gold = 90;
    p1.hp = 40;
    p1.x = 55;
    p2.status = "downed";
    p2.hp = 0;
    s.teamLevel = 5;
    s.totalKills = 77;
    s.elapsed = 300;
    s.groundZones.push({
      id: 1,
      ownerId: "p1",
      kind: "toxic",
      x: 0,
      z: 0,
      radius: 2,
      remaining: 2,
      duration: 2,
      tickTimer: 0,
      tickInterval: 0.5,
      damagePerTick: 10,
      slowFactor: 0,
      healPerTick: 0,
    });
    s.openedChestIds["0:0:0"] = true;
    const oldSeed = s.seed;
    s.phase = "stageclear";

    const ev = advanceStage(s);
    expect(ev.length).toBeGreaterThan(0);
    expect(s.stage).toBe(2);
    expect(s.seed).not.toBe(oldSeed);
    expect(s.groundZones).toEqual([]);
    expect(s.enemies).toEqual([]);
    expect(s.projectiles).toEqual([]);
    expect(s.openedChestIds).toEqual({});
    expect(s.teleporter.activated).toBe(false);
    expect(s.teamLevel).toBe(5);
    expect(s.totalKills).toBe(77);
    expect(p1.items.coruptia).toBe(3);
    expect(p1.synergies).toEqual(["mita_sistemica"]);
    expect(p1.gold).toBe(130);
    expect(p1.hp).toBe(p1.maxHp);
    expect(Math.hypot(p1.x, p1.z)).toBeLessThan(3);
    expect(p2.status).toBe("alive");
    expect(p2.hp).toBe(p2.maxHp);
    expect(p1.pendingLevelUps).toHaveLength(1);
    expect(s.phase).toBe("levelup");
    expect(s.nextEliteAtSec).toBe(420);
  });
});

describe("worldPlayerCount lock", () => {
  it("locks worldPlayerCount across mid-run disconnects and advanceStage so chunk chest layouts stay identical", () => {
    const roster = [
      { id: "p1", name: "A" },
      { id: "p2", name: "B" },
      { id: "p3", name: "C" },
      { id: "p4", name: "D" },
    ];
    const s = createRunState("lock-seed", roster);
    expect(s.worldPlayerCount).toBe(4);
    removePlayer(s, "p2");
    removePlayer(s, "p3");
    removePlayer(s, "p4");
    expect(s.worldPlayerCount).toBe(4);

    // Move p1 into fresh far chunks and verify generated chests match playerCount=4 (not 1)
    s.players.p1!.x = 320;
    s.players.p1!.z = 320;
    stepSimulation(s, { p1: idleInput(1, { aimX: 320, aimZ: 321 }) }, 1 / 60);
    expect(s.activeChunks["10,10"]!.chests).toEqual(generateChunk(s.seed, 10, 10, 4).chests);

    s.phase = "stageclear";
    advanceStage(s);
    expect(s.worldPlayerCount).toBe(4);
  });
});

describe("territorial mountain bears & heal orbs (Stage 3A)", () => {
  function findMountainChunk(seed: number): { cx: number; cz: number } {
    for (let cx = -8; cx <= 8; cx++) {
      for (let cz = -8; cz <= 8; cz++) {
        const bp = generateChunk(seed, cx, cz, 1);
        if (bp.biome === "mountain" && bp.bearDens.length > 0) return { cx, cz };
      }
    }
    throw new Error("no mountain chunk found");
  }

  it("spawns idle bear at mountain bearDen, ignores it in auto-aim while passive, and aggros within 9.5u or on hit", () => {
    const s = createRunState("bear-seed-1", [{ id: "p1", name: "P1", characterId: "sosoaca" }]);
    const m = findMountainChunk(s.seed);
    const bp = generateChunk(s.seed, m.cx, m.cz, 1);
    const den = bp.bearDens[0]!;
    const p1 = s.players.p1!;
    p1.items.bancomat = 3;
    p1.items.microfon = 3;
    p1.bancomatCooldown = 0;
    p1.microfonCooldown = 0;
    p1.invulnTimer = 10;

    // Place player 15u away from bear (inside chunk window, outside 9.5u aggro)
    p1.x = den.x + 15;
    p1.z = den.z;
    s.spawnAccumulator = -999;
    const ev1 = stepSimulation(s, { p1: idleInput(1, { aimX: den.x, aimZ: den.z }) }, 1 / 60);
    const bear = s.enemies.find((e) => e.kind === "bear" && e.denId === den.id);
    expect(bear).toBeDefined();
    expect(bear!.territorialState).toBe("idle");
    // Auto-aim weapons must NOT fire at passive idle bears
    expect(s.projectiles.some((pr) => pr.kind === "coin")).toBe(false);
    expect(ev1.some((e) => e.kind === "beam")).toBe(false);

    // Move player within 9.5u -> bear roars and switches to aggro
    p1.x = den.x + 7.5;
    p1.z = den.z;
    const ev2 = stepSimulation(s, { p1: idleInput(2, { aimX: den.x, aimZ: den.z }) }, 1 / 60);
    expect(bear!.territorialState).toBe("aggro");
    expect(ev2.some((e) => e.kind === "sfx" && e.sound === "bearRoar")).toBe(true);
    expect(bear!.calloutTimer).toBeGreaterThan(0);
  });

  it("damaged bear leashes back > 26u without infinite roar loop, heals at spawn, and despawns if home chunk unloaded", () => {
    const s = createRunState("bear-seed-2", [{ id: "p1", name: "P1", characterId: "vadim" }]);
    const m = findMountainChunk(s.seed);
    const den = generateChunk(s.seed, m.cx, m.cz, 1).bearDens[0]!;
    const p1 = s.players.p1!;
    p1.invulnTimer = 10;
    p1.x = den.x + 2.5;
    p1.z = den.z;
    s.spawnAccumulator = -999;

    // Shoot bear directly -> provokes aggro & damages it
    for (let i = 0; i < 6; i++) {
      stepSimulation(s, { p1: idleInput(i + 1, { aimX: den.x, aimZ: den.z, fire: i === 0 }) }, 1 / 60);
    }
    const bear = s.enemies.find((e) => e.kind === "bear" && e.denId === den.id)!;
    expect(bear.territorialState).toBe("aggro");
    bear.hp = Math.max(10, bear.maxHp - 40);

    // Flee > 26u (still inside active chunks) -> bear leashes back to idle without roaring repeatedly
    p1.x = den.homeX + 30;
    p1.z = den.homeZ;
    let roarCount = 0;
    for (let i = 0; i < 20; i++) {
      const ev = stepSimulation(s, { p1: idleInput(20 + i) }, 1 / 60);
      roarCount += ev.filter((e) => e.kind === "sfx" && e.sound === "bearRoar").length;
    }
    expect(bear.territorialState).toBe("idle");
    expect(roarCount).toBe(0);

    // Move far enough to unload bear's home chunk -> idle bear despawns cleanly (not orphaned)
    p1.x = den.homeX + 200;
    p1.z = den.homeZ + 200;
    stepSimulation(s, { p1: idleInput(100) }, 1 / 60);
    expect(s.enemies.some((e) => e.id === bear.id)).toBe(false);
  });

  it("killing bear records clearedBearDenIds, drops guaranteed heal orb even at MAX_DROPS, and full-HP player skips heal orb", () => {
    const s = createRunState("bear-seed-3", [
      { id: "p1", name: "Full", characterId: "sosoaca" },
      { id: "p2", name: "Hurt", characterId: "vadim" },
    ]);
    const m = findMountainChunk(s.seed);
    const den = generateChunk(s.seed, m.cx, m.cz, 2).bearDens[0]!;
    const p1 = s.players.p1!;
    const p2 = s.players.p2!;
    p1.invulnTimer = 10;
    p2.invulnTimer = 10;
    p1.x = den.x + 2;
    p1.z = den.z;
    p2.x = den.x + 25;
    p2.z = den.z;
    s.spawnAccumulator = -999;

    stepSimulation(s, { p1: idleInput(1), p2: idleInput(1) }, 1 / 60);
    const bear = s.enemies.find((e) => e.kind === "bear" && e.denId === den.id)!;
    expect(bear).toBeDefined();

    // Fill drops to MAX_DROPS (180) so guaranteed bear heal orb must still spawn
    for (let i = 0; i < 180; i++) {
      s.drops.push({ id: 9000 + i, kind: "xp", x: den.x + 40, z: den.z + 40, value: 5, age: 0 });
    }
    bear.hp = 1;
    // Kill bear with p1 shot
    for (let i = 0; i < 5; i++) {
      stepSimulation(
        s,
        { p1: idleInput(10 + i, { aimX: bear.x, aimZ: bear.z, fire: i === 0 }), p2: idleInput(10 + i) },
        1 / 60,
      );
    }
    expect(s.clearedBearDenIds[den.id]).toBe(true);
    const healOrb = s.drops.find((d) => d.kind === "heal");
    expect(healOrb).toBeDefined();
    expect(healOrb!.value).toBe(15);

    // Full-HP p1 standing right on top of heal orb does NOT collect it
    p1.hp = p1.maxHp;
    p1.x = healOrb!.x;
    p1.z = healOrb!.z;
    stepSimulation(s, { p1: idleInput(30), p2: idleInput(30) }, 1 / 60);
    expect(s.drops.some((d) => d.id === healOrb!.id)).toBe(true);

    // Injured p2 walks onto heal orb -> collects +15 HP, emits heal popup & heal SFX
    p2.hp = p2.maxHp - 25;
    p2.x = healOrb!.x;
    p2.z = healOrb!.z;
    const evHeal = stepSimulation(s, { p1: idleInput(31), p2: idleInput(31) }, 1 / 60);
    expect(s.drops.some((d) => d.id === healOrb!.id)).toBe(false);
    expect(p2.hp).toBeCloseTo(p2.maxHp - 10, 1);
    expect(evHeal.some((e) => e.kind === "damageNumber" && e.heal === true && e.amount === 15)).toBe(true);
    expect(evHeal.some((e) => e.kind === "sfx" && e.sound === "heal")).toBe(true);

    // Unload and reload mountain chunk -> cleared den does NOT respawn bear
    p1.x = den.x + 220;
    p2.x = den.x + 220;
    stepSimulation(s, { p1: idleInput(40), p2: idleInput(40) }, 1 / 60);
    p1.x = den.x + 12;
    p2.x = den.x + 12;
    stepSimulation(s, { p1: idleInput(41), p2: idleInput(41) }, 1 / 60);
    expect(s.enemies.some((e) => e.denId === den.id)).toBe(false);
  });

  it("does not oscillate into 30Hz bearRoar loops when player steps just past the 26u leash while within 9.5u of bear", () => {
    const s = createRunState("bear-leash-hyst", [{ id: "p1", name: "P1", characterId: "vadim" }]);
    const m = findMountainChunk(s.seed);
    const den = generateChunk(s.seed, m.cx, m.cz, 1).bearDens[0]!;
    const p1 = s.players.p1!;
    p1.invulnTimer = 10;
    p1.x = den.x + 5;
    p1.z = den.z;
    s.spawnAccumulator = -999;

    stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
    const bear = s.enemies.find((e) => e.kind === "bear" && e.denId === den.id)!;
    expect(bear.territorialState).toBe("aggro");

    // Bear chased to 22u from home; player steps just past 26u (only 4.5u from bear, < 9.5u!)
    bear.x = den.homeX + 22;
    bear.z = den.homeZ;
    p1.x = den.homeX + 26.5;
    p1.z = den.homeZ;

    let roars = 0;
    for (let i = 0; i < 30; i++) {
      const ev = stepSimulation(s, { p1: idleInput(10 + i) }, 1 / 60);
      roars += ev.filter((e) => e.kind === "sfx" && e.sound === "bearRoar").length;
    }
    expect(bear.territorialState).toBe("idle");
    expect(roars).toBe(0);

    // Boundary kiting inside 26u: bear stepped past 26.1u while player stands at 20u
    bear.territorialState = "aggro";
    bear.attackCooldown = 0;
    bear.x = den.homeX + 26.2;
    bear.z = den.homeZ;
    p1.x = den.homeX + 20;
    p1.z = den.homeZ;
    let boundaryRoars = 0;
    for (let i = 0; i < 30; i++) {
      const ev = stepSimulation(s, { p1: idleInput(50 + i) }, 1 / 60);
      boundaryRoars += ev.filter((e) => e.kind === "sfx" && e.sound === "bearRoar").length;
    }
    expect(boundaryRoars).toBe(0);
  });
});

describe("journalists & winged handcuffs kamikaze (Stage 3B)", () => {
  function mkUnit(id: number, kind: "paparazzi" | "cameraman" | "editor" | "handcuff", x: number, z = 0, hp = 120) {
    return {
      id,
      kind,
      x,
      z,
      vx: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      yaw: 0,
      hp,
      maxHp: hp,
      radius: kind === "editor" ? 1.25 : kind === "cameraman" ? 0.85 : 0.68,
      speed: kind === "paparazzi" ? 7.3 : kind === "handcuff" ? 6.4 : 4.0,
      damage: kind === "handcuff" ? 28 : kind === "editor" ? 23 : 16,
      scale: 1,
      xpValue: 28,
      goldValue: 10,
      knockbackResist: 0,
      ignoreLow: kind === "handcuff",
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
      bossPhaseTimer: 99,
      bossChargeTimer: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 0,
      bossChargeTelegraph: 0,
      bossPatternIndex: 0,
    };
  }

  it("paparazzi camera flash slows and damages player when LOS clear, and is blocked by tall collider", () => {
    const s = createRunState("pap-los", [{ id: "p1", name: "P1", characterId: "basescu" }]);
    const p1 = s.players.p1!;
    p1.invulnTimer = 0;
    p1.x = 0;
    p1.z = 0;
    s.spawnAccumulator = -999;

    // Blocked by tall collider at x = 3 -> no flash
    s.activeChunks["0,0"]!.colliders.push({ kind: "aabb", minX: 2.5, maxX: 3.5, minZ: -2, maxZ: 2, heightClass: "tall" });
    const pap = mkUnit(1, "paparazzi", 5.5, 0);
    s.enemies.push(pap);
    const evBlocked = stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
    expect(evBlocked.some((e) => e.kind === "sfx" && e.sound === "flash")).toBe(false);
    expect(p1.slowTimer).toBe(0);

    // Clear LOS -> camera flash applies slow (0.22 / 0.8s) before damagePlayer
    s.activeChunks["0,0"]!.colliders.pop();
    pap.x = 5.5;
    pap.z = 0;
    const hpBefore = p1.hp;
    const evClear = stepSimulation(s, { p1: idleInput(2) }, 1 / 60);
    expect(evClear.some((e) => e.kind === "sfx" && e.sound === "flash")).toBe(true);
    expect(p1.hp).toBeLessThan(hpBefore);
    expect(p1.slowTimer).toBeGreaterThan(0.5);
    expect(p1.slowFactor).toBeCloseTo(0.22, 2);
  });

  it("cameraman fires news spotlight orb and editor fires 3-orb news spread while walking", () => {
    const s = createRunState("cam-ed", [{ id: "p1", name: "P1", characterId: "basescu" }]);
    const p1 = s.players.p1!;
    p1.invulnTimer = 10;
    s.spawnAccumulator = -999;

    const cam = mkUnit(1, "cameraman", 11, 0);
    s.enemies.push(cam);
    stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
    expect(s.fireballs.filter((f) => f.kind === "news")).toHaveLength(1);

    s.enemies.length = 0;
    s.fireballs.length = 0;
    const ed = mkUnit(2, "editor", 12, 0, 480);
    s.enemies.push(ed);
    stepSimulation(s, { p1: idleInput(2) }, 1 / 60);
    expect(s.fireballs.filter((f) => f.kind === "news")).toHaveLength(3);
    expect(ed.x).toBeLessThan(12); // walks while firing
  });

  it("handcuff arms 0.52s fuse within 3.1u, does not freeze when stunned, skips contact double-hit, explodes 3.6u AoE with 0 XP/gold", () => {
    const s = createRunState("cuff-boom", [{ id: "p1", name: "P1", characterId: "basescu" }]);
    const p1 = s.players.p1!;
    p1.invulnTimer = 0;
    p1.x = 0;
    p1.z = 0;
    s.spawnAccumulator = -999;

    const cuff = mkUnit(1, "handcuff", 1.2, 0, 42);
    s.enemies.push(cuff);
    const hpStart = p1.hp;

    // Tick 1: arms fuse (0.52s) and skips generic contact damage even at 1.2u
    const evArm = stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
    expect(evArm.some((e) => e.kind === "sfx" && e.sound === "handcuffFuse")).toBe(true);
    expect(cuff.fuseTimer).toBeGreaterThan(0.45);
    expect(p1.hp).toBe(hpStart); // NO premature contact hit!

    // Stun handcuff while armed -> fuse still ticks down and detonates
    cuff.stunTimer = 2.0;
    let boomSeen = false;
    for (let i = 0; i < 40; i++) {
      const ev = stepSimulation(s, { p1: idleInput(2 + i) }, 0.02);
      if (ev.some((e) => e.kind === "sfx" && e.sound === "boom")) boomSeen = true;
    }
    expect(boomSeen).toBe(true);
    expect(s.enemies.some((e) => e.id === 1)).toBe(false);
    expect(p1.hp).toBeGreaterThanOrEqual(hpStart - 28);
    expect(p1.hp).toBeLessThan(hpStart - 27); // exact single 28 AoE hit (+ tiny passive regen)
    expect(s.totalKills).toBe(0);
    expect(p1.gold).toBe(0);
    expect(s.drops).toHaveLength(0);
  });

  it("killing armed handcuff before fuse expires awards XP/gold with no explosion", () => {
    const s = createRunState("cuff-kill", [{ id: "p1", name: "P1", characterId: "basescu" }]);
    const p1 = s.players.p1!;
    p1.invulnTimer = 0;
    p1.x = 0;
    p1.z = 0;
    s.spawnAccumulator = -999;

    const cuff = mkUnit(1, "handcuff", 2.4, 0, 1);
    s.enemies.push(cuff);
    const hpStart = p1.hp;

    // Arm fuse and shoot it immediately
    let boomSeen = false;
    for (let i = 0; i < 6; i++) {
      const ev = stepSimulation(s, { p1: idleInput(1 + i, { aimX: 5, aimZ: 0, fire: i === 0 }) }, 1 / 60);
      if (ev.some((e) => e.kind === "sfx" && e.sound === "boom")) boomSeen = true;
    }
    expect(boomSeen).toBe(false);
    expect(p1.hp).toBe(hpStart);
    expect(s.totalKills).toBe(1);
    expect(p1.gold).toBe(10);
    expect(s.teamXp + s.drops.length).toBeGreaterThan(0);
  });
});

describe("boss rework & escalated Ion Iliescu Phase 1/2 (Stage 3C)", () => {
  it("mediaBoss summons reporters+paparazzi and justiceBoss summons handcuffs+anchors", () => {
    const s1 = createRunState("boss-m1", [{ id: "p1", name: "P1" }]);
    const p1 = s1.players.p1!;
    p1.x = s1.teleporter.x + 2;
    p1.z = s1.teleporter.z;
    p1.invulnTimer = 10;
    s1.spawnAccumulator = -999;
    stepSimulation(s1, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const mb = s1.enemies.find((e) => e.kind === "mediaBoss")!;
    expect(mb).toBeDefined();
    mb.bossPatternIndex = 2;
    mb.bossPhaseTimer = 0.001;
    stepSimulation(s1, { p1: idleInput(2) }, 1 / 60);
    expect(s1.enemies.some((e) => e.kind === "reporter")).toBe(true);
    expect(s1.enemies.some((e) => e.kind === "paparazzi")).toBe(true);

    const s2 = createRunState("boss-j2", [{ id: "p1", name: "P1" }]);
    s2.stage = 2;
    const p2 = s2.players.p1!;
    p2.x = s2.teleporter.x + 2;
    p2.z = s2.teleporter.z;
    p2.invulnTimer = 10;
    s2.spawnAccumulator = -999;
    stepSimulation(s2, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const jb = s2.enemies.find((e) => e.kind === "justiceBoss")!;
    expect(jb).toBeDefined();
    jb.bossPatternIndex = 2;
    jb.bossPhaseTimer = 0.001;
    stepSimulation(s2, { p1: idleInput(2) }, 1 / 60);
    expect(s2.enemies.filter((e) => e.kind === "handcuff")).toHaveLength(2);
    expect(s2.enemies.filter((e) => e.kind === "anchor")).toHaveLength(2);
  });

  it("iliescu Phase 1 starts with promoted 8-orb radial clock bursts and double-ring charge impact", () => {
    const s = createRunState("il-p1", [{ id: "p1", name: "P1" }]);
    s.stage = 3;
    const p1 = s.players.p1!;
    p1.x = s.teleporter.x + 2;
    p1.z = s.teleporter.z;
    p1.invulnTimer = 10;
    s.spawnAccumulator = -999;
    stepSimulation(s, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const il = s.enemies.find((e) => e.kind === "iliescu")!;
    expect(il.bossPhase).toBe(1);

    // Pattern 0 in Phase 1 -> 8 clock orbs (promoted from old Phase 2!)
    il.bossPatternIndex = 0;
    il.bossPhaseTimer = 0.001;
    stepSimulation(s, { p1: idleInput(2) }, 1 / 60);
    expect(s.fireballs.filter((f) => f.kind === "clock")).toHaveLength(8);

    // Charge completion in Phase 1 -> double concentric clock shockwaves (6.5u + 10.5u)
    s.fireballs.length = 0;
    il.bossChargeTelegraph = 0;
    il.bossChargeTimer = 0.01;
    il.bossChargeDirX = 1;
    il.bossChargeDirZ = 0;
    stepSimulation(s, { p1: idleInput(3) }, 0.02);
    const rings = s.fireballs.filter((f) => f.kind === "clock" && f.flightDuration === 0).map((f) => f.radius);
    expect(rings).toContain(6.5);
    expect(rings).toContain(10.5);
  });

  it("iliescu Phase 2 spawns rotating SweepBeam with 0.45s ICD and removes it immediately if Iliescu dies", () => {
    const s = createRunState("il-p2-beam", [{ id: "p1", name: "P1", characterId: "basescu" }]);
    s.stage = 3;
    const p1 = s.players.p1!;
    p1.x = s.teleporter.x + 2;
    p1.z = s.teleporter.z;
    p1.invulnTimer = 0;
    s.spawnAccumulator = -999;
    stepSimulation(s, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const il = s.enemies.find((e) => e.kind === "iliescu")!;
    il.x = s.teleporter.x;
    il.z = s.teleporter.z;
    p1.x = s.teleporter.x;
    p1.z = s.teleporter.z + 6;
    il.bossPhase = 2;
    il.phaseTransitionTimer = 0;
    il.bossPatternIndex = 0;
    il.bossPhaseTimer = 0.001;

    stepSimulation(s, { p1: idleInput(2) }, 1 / 60);
    expect(s.sweepBeams).toHaveLength(1);
    const beam = s.sweepBeams[0]!;
    expect(beam.length).toBeCloseTo(15.5, 2);
    expect(beam.telegraphDuration).toBeCloseTo(0.75, 2);
    expect(il.bossPhaseTimer).toBeGreaterThanOrEqual(3.0);

    // Advance into active sweep right across player -> hits once, respects 0.45s ICD
    beam.elapsed = 0.75;
    beam.angle = 0; // dir = (sin 0, cos 0) = (0, 1) -> straight toward p1 at (0, +6)
    const hpBefore = p1.hp;
    stepSimulation(s, { p1: idleInput(3) }, 0.02);
    expect(p1.hp).toBeLessThan(hpBefore);
    const hpAfterHit = p1.hp;
    p1.invulnTimer = 0;
    stepSimulation(s, { p1: idleInput(4) }, 0.02);
    expect(p1.hp).toBeGreaterThanOrEqual(hpAfterHit); // per-player 0.45s ICD prevents instant repeat hit

    // Kill Iliescu -> beam disappears immediately on next tick (no phantom beams)
    il.hp = 0;
    stepSimulation(s, { p1: idleInput(5) }, 1 / 60);
    expect(s.sweepBeams).toHaveLength(0);
  });

  it("iliescu Phase 2 drops 2 non-stacking temporal zones + 10-orb spiral, triple-ring charge, and 3 handcuffs + 2 cameramen", () => {
    const s = createRunState("il-p2-all", [{ id: "p1", name: "P1", characterId: "basescu" }]);
    s.stage = 3;
    const p1 = s.players.p1!;
    p1.x = s.teleporter.x + 2;
    p1.z = s.teleporter.z;
    p1.invulnTimer = 10;
    s.spawnAccumulator = -999;
    stepSimulation(s, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const il = s.enemies.find((e) => e.kind === "iliescu")!;
    il.x = s.teleporter.x;
    il.z = s.teleporter.z;
    p1.x = s.teleporter.x;
    p1.z = s.teleporter.z + 8;
    il.bossPhase = 2;
    il.phaseTransitionTimer = 0;

    // Pattern 1: 2 non-stacking temporal zones + 10-orb clock spiral
    il.bossPatternIndex = 1;
    il.bossPhaseTimer = 0.001;
    stepSimulation(s, { p1: idleInput(2) }, 1 / 60);
    const tZones = s.groundZones.filter((z) => z.kind === "temporal");
    expect(tZones).toHaveLength(2);
    expect(Math.hypot(tZones[0]!.x - tZones[1]!.x, tZones[0]!.z - tZones[1]!.z)).toBeGreaterThan(2.0);
    expect(s.fireballs.filter((f) => f.kind === "clock")).toHaveLength(10);

    // Pattern 2: charge completion spawns 3 staggered concentric rings (5.5, 9.5, 13.5)
    s.fireballs.length = 0;
    il.bossChargeTelegraph = 0;
    il.bossChargeTimer = 0.01;
    il.bossChargeDirX = 0;
    il.bossChargeDirZ = 1;
    stepSimulation(s, { p1: idleInput(3) }, 0.02);
    const p2Rings = s.fireballs
      .filter((f) => f.kind === "clock" && f.flightDuration === 0)
      .map((f) => ({ r: f.radius, td: f.telegraphDuration }));
    expect(p2Rings).toHaveLength(3);
    expect(p2Rings.map((x) => x.r)).toEqual([5.5, 9.5, 13.5]);
    expect(p2Rings[0]!.td).toBeLessThan(p2Rings[1]!.td);
    expect(p2Rings[1]!.td).toBeLessThan(p2Rings[2]!.td);

    // Pattern 3: summons 3 handcuffs + 2 cameramen
    il.bossPatternIndex = 3;
    il.bossPhaseTimer = 0.001;
    stepSimulation(s, { p1: idleInput(4) }, 1 / 60);
    expect(s.enemies.filter((e) => e.kind === "handcuff")).toHaveLength(3);
    expect(s.enemies.filter((e) => e.kind === "cameraman")).toHaveLength(2);
  });
});
