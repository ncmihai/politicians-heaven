import { describe, expect, it } from "vitest";
import { MAX_LIVE_ENEMIES } from "./director";
import {
  addPlayer,
  chestCostForPlayer,
  chooseUpgrade,
  createRunState,
  removePlayer,
  stepSimulation,
  xpNeededForLevel,
} from "./simulation";
import type { PlayerInput, RunState } from "./types";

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
      kind: "forest",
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
      kind: "ice",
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
      kind: "ice",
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
      kind: "forest",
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
    const boss = state.enemies.find((e) => e.kind === "boss");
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

    // Charge to 100% with boss dead -> victory!
    state.teleporter.charge = 0.999;
    stepSimulation(state, { p1: idleInput(3), p2: idleInput(3) }, 0.05);
    expect(state.teleporter.charge).toBe(1);
    expect(state.phase).toBe("victory");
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
      kind: "forest",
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
      kind: "forest",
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
    const boss = state.enemies.find((e) => e.kind === "boss")!;
    // Position boss exactly 4.5 u from the center monolith (r=1.4) so raw summon ring intersects it
    boss.x = tp.x + 4.5;
    boss.z = tp.z;
    boss.bossPhaseTimer = 0.001;
    boss.bossPatternIndex = 2; // summon pattern
    state.elapsed = 0; // cos(0)*4.5, cos(pi)*4.5 -> lands right on tp.x!
    stepSimulation(state, { p1: idleInput(2) }, 1 / 60);
    const adds = state.enemies.filter((e) => e.kind !== "boss");
    expect(adds.length).toBeGreaterThanOrEqual(4);
    for (const add of adds) {
      expect(Math.hypot(add.x - tp.x, add.z - tp.z)).toBeGreaterThanOrEqual(1.4 + add.radius - 0.05);
    }
  });
});
