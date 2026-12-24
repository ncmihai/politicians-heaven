import { describe, expect, it } from "vitest";
import { makeStation } from "./campaign";
import { APPLAUSE_HP, CHARACTERS, CONVINCED_SECONDS, MAX_CONVINCED, RAGE_PER_HIT, SUSPENDED_HP_SHARE, SUSPENDED_SECONDS } from "./characters";
import { ENEMY_DAMAGE, MAX_LIVE_ENEMIES, getCoopMultipliers, objectiveNeeded } from "./director";
import { computePlayerStats, isChoiceEligible } from "./items";
import { BARICADA_SHOVE_RADIUS, tribunSpecialMult } from "./platforms";
import {
  SPRINT_SETTLE,
  SPRINT_SPEED_MULT,
  addPlayer,
  advanceStage,
  chestCostForPlayer,
  chooseUpgrade,
  createRunState,
  removePlayer,
  stepSimulation,
  xpNeededForLevel,
} from "./simulation";
import type { EnemyKind, CharacterId, PlatformId, PlayerInput, RunState, SimEvent, SynergyId } from "./types";
import type { StationId } from "./city";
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

/** Puts the team in the district of a station, as if somebody had just walked in. */
function campaignAt(state: RunState, id: StationId, stage = state.stage): RunState["teleporter"] {
  state.stage = stage;
  state.open = [id];
  state.teleporter = makeStation(state.seed, stage, state.playerOrder.length, id, true);
  return state.teleporter;
}

/** Skips the kill requirement for tests that only care about what happens once the Teleporter is activated. */
function unsealTeleporter(state: RunState): void {
  state.teleporter.progress = state.teleporter.needed;
}

describe("simulation", () => {
  it("tells the screen who goes down and which way: away from the player who did it, once each", () => {
    const state = createRunState("fall", [{ id: "p1", name: "V", characterId: "vadim" }]);
    const p = state.players.p1!;
    state.spawnAccumulator = 1;
    stepSimulation(state, { p1: idleInput(1) }, 1 / 60);
    const model = state.enemies[0]!;
    state.enemies = [
      { ...model, id: 501, x: p.x + 4, z: p.z, hp: 1, maxHp: 50, speed: 0, stunTimer: 9 },
      { ...model, id: 502, x: p.x + 5, z: p.z + 9, hp: 5000, maxHp: 5000, speed: 0, stunTimer: 9 },
    ];
    const falls: Extract<SimEvent, { kind: "fell" }>[] = [];
    for (let i = 0; i < 40; i++) {
      state.spawnAccumulator = 0;
      for (const ev of stepSimulation(state, { p1: idleInput(2 + i, { aimX: p.x + 10, aimZ: p.z, fire: true }) }, 1 / 60)) if (ev.kind === "fell") falls.push(ev);
    }
    expect(falls).toHaveLength(1);
    expect(falls[0]).toMatchObject({ id: 501, dx: 1 });
    expect(Math.abs(falls[0]!.dz)).toBeLessThan(0.05);
    // 25 damage where 1 was enough
    expect(falls[0]!.force).toBeGreaterThan(0.3);
    expect(falls[0]!.force).toBeLessThanOrEqual(1);
    expect(state.enemies.map((e) => e.id)).toEqual([502]);
  });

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
    expect(becaliRun.players.p1!.gold).toBe(CHARACTERS.becali.startGold);
    expect(createRunState("2026", [{ id: "p1", name: "V", characterId: "vadim" }]).players.p1!.gold).toBe(0);

    // Move + fire + dash
    const events1 = stepSimulation(state, { p1: idleInput(1, { moveX: 1, aimX: 15, fire: true, dash: true }) }, 1 / 60);
    expect(p1.x).toBeGreaterThan(0.2);
    expect(p1.dashTimer).toBeGreaterThan(0.25);
    expect(p1.invulnTimer).toBeGreaterThan(0.38);
    expect(state.projectiles.length).toBe(1);
    expect(events1.some((e) => e.kind === "sfx" && e.sound === "throwMuzzle")).toBe(true);
    expect(events1.some((e) => e.kind === "sfx" && e.sound === "dodge")).toBe(true);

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
    // A bigger team gets a bigger horde, so each crystal is worth less to it
    const share = getCoopMultipliers(2).spawnMult;
    coop.drops.push({ id: 501, kind: "xp", x: 0.5, z: 0, value: xpNeededForLevel(1) - 1, age: 0 });
    stepSimulation(coop, { p1: idleInput(1), p2: idleInput(1) }, 1 / 60);
    expect(coop.teamLevel).toBe(1);
    expect(coop.teamXp).toBeCloseTo((xpNeededForLevel(1) - 1) / share, 5);
    coop.drops.push({ id: 502, kind: "xp", x: 0.5, z: 0, value: xpNeededForLevel(1) * share, age: 0 });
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
    expect(chestCostForPlayer(p1, [])).toBe(70);
    expect(chestCostForPlayer(p1, ["taxe"])).toBe(42);

    p1.gold = 100;
    p1.x = starterChest.x;
    p1.z = starterChest.z;
    const ev = stepSimulation(state, { p1: idleInput(1, { interact: true }), p2: idleInput(1) }, 1 / 60);
    expect(ev.some((e) => e.kind === "chestOpened" && e.chestId === "0:0:0")).toBe(true);
    expect(p1.gold).toBe(30);
    expect(chestCostForPlayer(p1, [])).toBe(150);
    expect(chestCostForPlayer(p2, [])).toBe(70);
    // The opener picks 1 of 3 cards; the teammate gets nothing to pick
    expect(p1.pendingLevelUps).toHaveLength(1);
    expect(p1.pendingLevelUps[0]).toHaveLength(3);
    expect(p2.pendingLevelUps).toHaveLength(0);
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
    const tp = campaignAt(state, "victoria");
    const p1 = state.players.p1!;
    const p2 = state.players.p2!;
    p1.x = tp.x + 2.5;
    p1.z = tp.z;
    p2.x = 0;
    p2.z = 0; // far away (> 22 u)

    unsealTeleporter(state);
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
    state.teleporter.charge = 0.9999;
    stepSimulation(state, { p1: idleInput(3), p2: idleInput(3) }, 0.05);
    expect(state.teleporter.charge).toBe(1);
    expect(state.phase).toBe("stageclear");
  });

  it("does NOT trigger Victory at 100% charge while Boss is still alive", () => {
    const state = createRunState("tp-boss-alive", [{ id: "p1", name: "P1" }]);
    campaignAt(state, "victoria");
    const tp = state.teleporter;
    state.players.p1!.x = tp.x + 2.5;
    state.players.p1!.z = tp.z;
    unsealTeleporter(state);
    stepSimulation(state, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    state.teleporter.charge = 0.9999;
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
      kind: "cocalar",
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

    // Clear enemy and let p2 stand next to p1 for 3.1s -> back on their feet, weak
    coop.enemies.length = 0;
    const wait = (seconds: number) => {
      for (let t = 0; t < seconds; t += 0.05) {
        coop.enemies.length = 0;
        stepSimulation(coop, { p1: idleInput(2), p2: idleInput(2) }, 0.05);
      }
    };
    wait(3.2);
    expect(p1.status).toBe("alive");
    expect(p1.hp / p1.maxHp).toBeGreaterThan(0.34);
    expect(p1.hp / p1.maxHp).toBeLessThan(0.4);
    expect(p1.invulnTimer).toBeGreaterThan(1.5);

    // Falling again in the same stage makes the rescue slower
    p1.status = "downed";
    p1.hp = 0;
    p1.falls = 2;
    wait(3.2);
    expect(p1.status).toBe("downed");
    wait(2);
    expect(p1.status).toBe("alive");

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
      kind: "cocalar",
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
    const tp = campaignAt(state, "berceni");
    const p1 = state.players.p1!;
    p1.x = tp.x + 2.5;
    p1.z = tp.z;
    p1.invulnTimer = 5;
    unsealTeleporter(state);
    stepSimulation(state, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    const boss = state.enemies.find((e) => e.kind === "smecher")!;
    // Five metres from the ballot box (r=1.4), so that the ring he calls his friends into goes through it
    boss.x = tp.x - 5;
    boss.z = tp.z;
    boss.bossPhaseTimer = 0.001;
    boss.bossPatternIndex = 2; // summon pattern
    state.elapsed = 0; // cos(0) * 5 lands right on tp.x
    stepSimulation(state, { p1: idleInput(2) }, 1 / 60);
    const adds = state.enemies.filter((e) => e.kind !== "smecher");
    expect(adds.length).toBeGreaterThanOrEqual(3);
    for (const add of adds) {
      expect(Math.hypot(add.x - tp.x, add.z - tp.z)).toBeGreaterThanOrEqual(1.4 + add.radius - 0.05);
    }
  });

  it("re-rolls stale queued level-ups after filling the 3rd weapon slot and handles maxed reserve grants", () => {
    const state = createRunState("stale-q", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: true });
    const p1 = state.players.p1!;
    p1.items.plic = 1;
    p1.items.valiza = 1;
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
    expect(chooseUpgrade(state, "p1", 0)).toBe(true); // picks sarma (3rd weapon)
    expect(p1.pendingLevelUps).toHaveLength(1);
    for (const c of p1.pendingLevelUps[0]!) {
      expect(isChoiceEligible(p1, c)).toBe(true);
    }

    // Maxed player reserve grant + chest open
    const maxState = createRunState("max-res", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: true });
    const mp = maxState.players.p1!;
    mp.items.plic = 6;
    mp.items.valiza = 6;
    mp.items.sarma = 5;
    mp.items.cadenta = 5;
    mp.items.pierce = 5;
    mp.items.viteza = 5;
    mp.synergies = ["coloana_oficiala"];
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
    expect(maxState.phase).toBe("levelup");
    expect(mp.pendingLevelUps).toEqual([[{ kind: "reserve" }]]);
    expect(chooseUpgrade(maxState, "p1", 0)).toBe(true);
    expect(mp.bonusMaxHp).toBe(10);
    expect(mp.gold).toBe(135 - 70 + 35);
  });

  it("fires character-specific primaries, enforces Nokia anti-stunlock, damageTakenMult, and Becali gold/splash", () => {
    const mkEnemy = (id: number, kind: "reporter" | "cocalar" | "mediaBoss" | "editor", x: number, hp = 500, damage = 20) => ({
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
    expect(bec.players.p1!.gold - CHARACTERS.becali.startGold).toBe(12); // round(10 * 1.2)

    // damageTakenMult: contact 10 -> Șoșoacă loses 0.88 of what Băsescu loses
    const soso = createRunState("dmg-s", [{ id: "p1", name: "S", characterId: "sosoaca" }]);
    soso.players.p1!.invulnTimer = 0;
    soso.enemies.push(mkEnemy(30, "cocalar", 0.3, 100, 10));
    stepSimulation(soso, { p1: idleInput(1) }, 1 / 60);
    expect(soso.players.p1!.hp).toBe(130 - Math.round(10 * ENEMY_DAMAGE * 0.88));

    const bas = createRunState("dmg-b", [{ id: "p1", name: "B", characterId: "basescu" }]);
    bas.players.p1!.invulnTimer = 0;
    bas.enemies.push(mkEnemy(31, "cocalar", 0.3, 100, 10));
    stepSimulation(bas, { p1: idleInput(1) }, 1 / 60);
    expect(bas.players.p1!.hp).toBe(120 - Math.round(10 * ENEMY_DAMAGE));

    // One hit, however hard, never takes more than 40% of max HP
    bas.players.p1!.hp = 120;
    bas.players.p1!.invulnTimer = 0;
    bas.enemies = [mkEnemy(32, "cocalar", 0.3, 100, 500)];
    stepSimulation(bas, { p1: idleInput(2) }, 1 / 60);
    expect(bas.players.p1!.hp).toBe(120 * 0.6);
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

    // 1. Șoșoacă heals allies inside her radius, not outside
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
    // Amplificator Lv 3+ gives 1.25x heal
    expect(soso.players.p2!.hp).toBeGreaterThan(80 + CHARACTERS.sosoaca.special.heal * 1.25 - 0.01);
    expect(soso.players.p3!.hp).toBeLessThan(82);
    expect(soso.players.p1!.megaphoneCooldown).toBeCloseTo(6.5 * 0.65, 2);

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

  it("activates the 6 weapon Duo effects only when the synergy is owned", () => {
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

    // 2. breaking_news: every 2nd ordonanta cast strikes up to 5 nearby enemies
    for (const owned of [false, true]) {
      const s = createRunState("syn-bn", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.ordonanta = 2;
      p.items.microfon = 2;
      if (owned) p.synergies.push("breaking_news");
      p.microfonCooldown = 99;
      p.ordonantaCooldown = 0;
      p.ordonantaCastCount = 1;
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

    // 4. furtuna_electorala: tornado releases 4 butterflies when furtunaCooldown hits 0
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
      expect(s.projectiles.filter((pr) => pr.kind === "butterfly").length).toBe(owned ? 8 : 0); // 2 tornadoes * 4
    }

    // 5. banchet_de_criza: sarma mortar spawns with 1.6x radius & detonates 5 secondary bursts
    for (const owned of [false, true]) {
      const s = createRunState("syn-banc", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.sarma = 2;
      p.items.explosive = 2;
      if (owned) p.synergies.push("banchet_de_criza");
      p.sarmaCooldown = 0;
      const center = mk(1, 0, 0, 5000);
      const baseR = computePlayerStats(p.items, 1).sarmaRadius;
      const outer = mk(2, baseR + 1.4, 0, 500);
      s.enemies.push(center, outer);
      p.explodeCooldown = 99; // Moțiune Explozivă would add its own shockwave
      stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
      expect(s.mortars).toHaveLength(1);
      expect(s.mortars[0]!.radius).toBeCloseTo(owned ? baseR * 1.6 : baseR, 4);
      s.mortars[0]!.elapsed = s.mortars[0]!.flightDuration - 0.01;
      const ev = stepSimulation(s, { p1: idleInput(2) }, 0.02);
      expect(ev.filter((e) => e.kind === "shockwave").length).toBe(owned ? 6 : 1);
      expect(outer.hp < 500).toBe(owned);
    }

    // 6. scutul_privilegiatilor: kills inside coruptia heal +3 HP, limited by the heal budget
    for (const owned of [false, true]) {
      const s = createRunState("syn-scut", [{ id: "p1", name: "P1" }]);
      const p = s.players.p1!;
      p.items.coruptia = 2;
      p.items.vitalitate = 2;
      if (owned) p.synergies.push("scutul_privilegiatilor");
      p.hp = 50;
      p.coruptiaCooldown = 0;
      p.healBudget = 6;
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

  it("handles stageclear vs victory across stages 1/3/4/6 and preserves build in advanceStage", () => {
    for (const [stage, expected] of [
      [1, "stageclear"],
      [2, "stageclear"],
      [3, "victory"],
      [4, "stageclear"],
      [6, "victory"],
    ] as const) {
      const s = createRunState("st-end", [{ id: "p1", name: "P1" }]);
      campaignAt(s, stage % 3 === 0 ? "parlament" : "pipera", stage);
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
    // The same city: only what was in the way is gone
    expect(s.seed).toBe(oldSeed);
    expect(s.groundZones).toEqual([]);
    expect(s.enemies).toEqual([]);
    expect(s.projectiles).toEqual([]);
    expect(s.openedChestIds).toEqual({ "0:0:0": true });
    expect(s.teleporter.activated).toBe(false);
    expect(s.teamLevel).toBe(5);
    expect(s.totalKills).toBe(77);
    expect(p1.items.coruptia).toBe(3);
    expect(p1.synergies).toEqual(["mita_sistemica"]);
    expect(p1.gold).toBe(130);
    expect(p1.hp).toBe(p1.maxHp);
    expect(p1.x).toBe(55);
    expect(s.open).toHaveLength(2);
    expect(s.teleporter.chosen).toBe(false);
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
    for (let cx = 1; cx <= 7; cx++) {
      for (let cz = -9; cz <= -6; cz++) {
        const bp = generateChunk(seed, cx, cz, 1);
        if (bp.bearDens.length > 0) return { cx, cz };
      }
    }
    throw new Error("no bears in the forest");
  }

  it("spawns idle bear at its bin in Băneasa, ignores it in auto-aim while passive, and aggros within 9.5u or on hit", () => {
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
    const square = s.activeChunks["0,0"]!;
    s.activeChunks["0,0"] = { ...square, colliders: [{ kind: "aabb", minX: 2.5, maxX: 3.5, minZ: -2, maxZ: 2, heightClass: "tall" }] };
    const pap = mkUnit(1, "paparazzi", 5.5, 0);
    s.enemies.push(pap);
    const evBlocked = stepSimulation(s, { p1: idleInput(1) }, 1 / 60);
    expect(evBlocked.some((e) => e.kind === "sfx" && e.sound === "flash")).toBe(false);
    expect(p1.slowTimer).toBe(0);

    // Clear LOS -> it plants its feet and marks a circle; nothing hurts yet
    s.activeChunks["0,0"] = square;
    const flashTick = () => stepSimulation(s, { p1: idleInput(2) }, 1 / 60);
    pap.x = 3;
    pap.z = 0;
    pap.attackCooldown = 0;
    flashTick();
    const mark = s.fireballs.find((f) => f.kind === "flash")!;
    expect(mark).toBeDefined();
    expect(p1.hp).toBe(p1.maxHp);

    // Still inside when it goes off: damage and slow
    pap.x = 30;
    for (let i = 0; i < 60 && s.fireballs.length > 0; i++) flashTick();
    expect(p1.hp).toBeLessThan(p1.maxHp);
    expect(p1.slowTimer).toBeGreaterThan(0.5);
    expect(p1.slowFactor).toBeCloseTo(0.22, 2);

    // Walked out of the circle in time: no harm done
    p1.hp = p1.maxHp;
    p1.slowTimer = 0;
    p1.invulnTimer = 0;
    pap.x = 3;
    pap.attackCooldown = 0;
    flashTick();
    expect(s.fireballs.some((f) => f.kind === "flash")).toBe(true);
    pap.x = 30;
    p1.x = mark.targetX - mark.radius - 2;
    for (let i = 0; i < 60 && s.fireballs.length > 0; i++) flashTick();
    expect(p1.hp).toBe(p1.maxHp);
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
    expect(evArm.some((e) => e.kind === "sfx" && e.sound === "fuse")).toBe(true);
    expect(cuff.fuseTimer).toBeGreaterThan(0.45);
    expect(p1.hp).toBe(hpStart); // NO premature contact hit!

    // Stun handcuff while armed -> fuse still ticks down and detonates
    cuff.stunTimer = 2.0;
    let boomSeen = false;
    for (let i = 0; i < 40; i++) {
      const ev = stepSimulation(s, { p1: idleInput(2 + i) }, 0.02);
      if (ev.some((e) => e.kind === "sfx" && e.sound === "cuffs")) boomSeen = true;
    }
    expect(boomSeen).toBe(true);
    expect(s.enemies.some((e) => e.id === 1)).toBe(false);
    // Exactly one hit (28 at full strength, capped at 40% of max HP), plus a little regeneration
    const oneHit = Math.round(Math.min(28 * ENEMY_DAMAGE, hpStart * 0.4));
    expect(p1.hp).toBeGreaterThanOrEqual(hpStart - oneHit);
    expect(p1.hp).toBeLessThan(hpStart - oneHit + 1);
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
      if (ev.some((e) => e.kind === "sfx" && e.sound === "cuffs")) boomSeen = true;
    }
    expect(boomSeen).toBe(false);
    expect(p1.hp).toBe(hpStart);
    expect(s.totalKills).toBe(1);
    expect(p1.gold).toBe(10);
    expect(s.teamXp + s.drops.length).toBeGreaterThan(0);
  });
});

describe("Teleporter signatures (stage pacing)", () => {
  function defeatOne(state: RunState, seq: number): SimEvent[] {
    const p1 = state.players.p1!;
    p1.invulnTimer = 5;
    p1.megaphoneCooldown = 0;
    state.enemies.length = 0;
    state.spawnAccumulator = 0;
    const e = structuredClone(enemyTemplate);
    e.id = 900000 + seq;
    e.x = p1.x + 2;
    e.z = p1.z;
    e.hp = 1;
    state.enemies.push(e);
    return stepSimulation(state, { p1: idleInput(seq, { megaphone: true }) }, 1 / 60);
  }
  const enemyTemplate = (() => {
    const s = createRunState("sig-template", [{ id: "p1", name: "P1" }]);
    for (let i = 0; i < 600 && !s.enemies.some((e) => e.kind === "reporter"); i++) stepSimulation(s, { p1: idleInput(i + 1) }, 1 / 60);
    return structuredClone(s.enemies.find((e) => e.kind === "reporter")!);
  })();

  it("keeps the Teleporter sealed until enough enemies are defeated, then summons the boss", () => {
    const state = createRunState("sig-gate", [{ id: "p1", name: "P1" }]);
    const p1 = state.players.p1!;
    const tp = campaignAt(state, "pipera");
    expect(tp).toMatchObject({ objective: "signatures", progress: 0, needed: objectiveNeeded("signatures", 1, 1) });
    p1.x = tp.x + 2.5;
    p1.z = tp.z;

    const denied = stepSimulation(state, { p1: idleInput(1, { interact: true }) }, 1 / 60);
    expect(tp.activated).toBe(false);
    expect(denied.some((e) => e.kind === "toast" && e.playerId === "p1" && e.message.startsWith("Secția e închisă"))).toBe(true);

    tp.progress = tp.needed - 2;
    const before = state.totalKills;
    expect(defeatOne(state, 2).some((e) => e.kind === "toast" && e.message.startsWith("Gata!"))).toBe(false);
    expect(tp.progress).toBe(tp.needed - 1);
    expect(defeatOne(state, 3).filter((e) => e.kind === "toast" && e.message.startsWith("Gata!"))).toHaveLength(1);
    expect(tp.progress).toBe(tp.needed);
    defeatOne(state, 4);
    expect(tp.progress).toBe(tp.needed);
    expect(state.totalKills).toBe(before + 3);

    const ev = stepSimulation(state, { p1: idleInput(5, { interact: true }) }, 1 / 60);
    expect(tp.activated).toBe(true);
    expect(ev.some((e) => e.kind === "bossSpawned")).toBe(true);
  });

  it("asks more in co-op, less again when a teammate leaves, and starts over each stage", () => {
    const state = createRunState("sig-coop", [
      { id: "p1", name: "P1" },
      { id: "p2", name: "P2" },
    ]);
    campaignAt(state, "pipera");
    const alone = objectiveNeeded("signatures", 1, 1);
    expect(state.teleporter.needed).toBeGreaterThan(alone);
    state.teleporter.progress = 70;
    removePlayer(state, "p2");
    expect(state.teleporter).toMatchObject({ progress: 70, needed: alone });

    state.phase = "stageclear";
    advanceStage(state);
    expect(state.teleporter).toMatchObject({ progress: 0, activated: false, chosen: false });
  });

  it("fills the press conference only while someone alive stands in the ring", () => {
    const state = createRunState("conf", [{ id: "p1", name: "P1" }]);
    const tp = campaignAt(state, "victoria", 2);
    const p1 = state.players.p1!;
    expect(Math.hypot(tp.objX, tp.objZ)).toBeGreaterThan(20);
    stepSimulation(state, { p1: idleInput(1) }, 0.05);
    expect(tp.progress).toBe(0);
    p1.x = tp.objX;
    p1.z = tp.objZ;
    stepSimulation(state, { p1: idleInput(2) }, 0.05);
    expect(tp.progress).toBeCloseTo(0.05, 5);
    tp.progress = tp.needed - 0.01;
    p1.x = tp.objX;
    p1.z = tp.objZ;
    const ev = stepSimulation(state, { p1: idleInput(3) }, 0.05);
    expect(tp.progress).toBe(tp.needed);
    expect(ev.some((e) => e.kind === "toast" && e.message.startsWith("Gata!"))).toBe(true);
  });

  it("sends Redactori-Șefi one at a time for the duel and counts only them", () => {
    const state = createRunState("duel", [{ id: "p1", name: "P1" }]);
    expect(campaignAt(state, "parlament", 3)).toMatchObject({ objective: "editors", needed: objectiveNeeded("editors", 3, 1) });
    const p1 = state.players.p1!;
    let seq = 0;
    const run = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        p1.invulnTimer = 5;
        stepSimulation(state, { p1: idleInput(++seq) }, 1 / 60);
      }
    };
    run(400);
    const editors = state.enemies.filter((e) => e.kind === "editor");
    expect(editors).toHaveLength(1);
    expect(state.teleporter.progress).toBe(0);
    editors[0]!.hp = 1;
    editors[0]!.x = p1.x + 2;
    editors[0]!.z = p1.z;
    stepSimulation(state, { p1: idleInput(++seq, { megaphone: true }) }, 1 / 60);
    expect(state.teleporter.progress).toBe(1);
    expect(p1.pendingLevelUps.at(-1)!.some((c) => c.kind === "item" && c.levels === 2)).toBe(true);
  });
});

describe("Duos, evolutions, promises and news", () => {
  it("unlocks a Duo by itself when the pick brings both items to Lv 2", () => {
    const state = createRunState("auto-duo", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: true });
    const p1 = state.players.p1!;
    p1.items.valiza = 2;
    p1.items.bancomat = 1;
    p1.pendingLevelUps = [[{ kind: "item", itemId: "bancomat" }]];
    const events: SimEvent[] = [];
    expect(chooseUpgrade(state, "p1", 0, events)).toBe(true);
    expect(p1.synergies).toEqual(["cont_offshore"]);
    expect(events.some((e) => e.kind === "toast" && e.message.includes("Cont Offshore"))).toBe(true);
  });

  it("fires faster after a Dodge with Coloana Oficială and homes with Ploaie de Amendamente", () => {
    const shot = (synergies: SynergyId[], dashCooldown: number) => {
      const state = createRunState("fire-duos", [{ id: "p1", name: "P1" }]);
      const p1 = state.players.p1!;
      p1.synergies = synergies;
      p1.dashCooldown = dashCooldown;
      stepSimulation(state, { p1: idleInput(1, { fire: true }) }, 1 / 60);
      return { cooldown: p1.fireCooldown, proj: state.projectiles[0]! };
    };
    const base = shot([], 1);
    expect(shot(["coloana_oficiala"], 1).cooldown).toBeCloseTo(base.cooldown / 2, 5);
    expect(shot(["coloana_oficiala"], 0).cooldown).toBeCloseTo(base.cooldown, 5);
    const rain = shot(["ploaie_de_amendamente"], 0).proj;
    expect(rain.damage).toBeCloseTo(base.proj.damage * 1.6, 5);
    expect(rain.homingTurnRate).toBeGreaterThan(0);
  });

  it("offers 3 promises at stage clear, keeps only one that was offered, and applies it to the run", () => {
    const state = createRunState("promise", [{ id: "p1", name: "P1" }]);
    const tp = state.teleporter;
    const p1 = state.players.p1!;
    Object.assign(tp, { activated: true, bossDefeated: true, charge: 1 });
    p1.invulnTimer = 5;
    stepSimulation(state, { p1: idleInput(1) }, 1 / 60);
    expect(state.phase).toBe("stageclear");
    expect(new Set(state.promiseOffer).size).toBe(3);

    const missing = (["pensii", "taxe", "autostrazi", "anticoruptie", "aparat", "spitale"] as const).find((id) => !state.promiseOffer.includes(id))!;
    const other = structuredClone(state);
    advanceStage(other, missing);
    expect(other.promises).toEqual([]);
    expect(other.stage).toBe(2);

    state.promiseOffer = ["anticoruptie", "pensii", "taxe"];
    advanceStage(state, "anticoruptie");
    expect(state.promises).toEqual(["anticoruptie"]);
    expect(state.promiseOffer).toEqual([]);
    expect(p1.maxHp).toBe(Math.round(130 * 0.75));
    expect(p1.hp).toBe(p1.maxHp);
  });

  it("airs one news story at a time, never during the boss, and never the same twice in a row", () => {
    const state = createRunState("news", [{ id: "p1", name: "P1" }]);
    const p1 = state.players.p1!;
    const aired: string[] = [];
    let last: string | null = null;
    for (let i = 0; i < 20 * 330; i++) {
      p1.invulnTimer = 5;
      p1.hp = p1.maxHp;
      state.enemies.length = Math.min(state.enemies.length, 10);
      stepSimulation(state, { p1: idleInput(i + 1) }, 1 / 20);
      const now = state.news && state.news.remaining > 0 ? state.news.kind : null;
      if (now && now !== last) aired.push(now);
      last = now;
    }
    expect(aired.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < aired.length; i++) expect(aired[i]).not.toBe(aired[i - 1]);

    state.teleporter.activated = true;
    state.news = null;
    state.nextNewsAtSec = 0;
    stepSimulation(state, { p1: idleInput(1) }, 1 / 60);
    expect(state.news).toBeNull();
  });

  it("does not refill the health of someone who picks a card while lying on the ground", () => {
    const state = createRunState("jos", [{ id: "p1", name: "P1" }, { id: "p2", name: "P2" }], { pauseOnLevelUp: false });
    const p1 = state.players.p1!;
    Object.assign(p1, { status: "downed", hp: 0, pendingLevelUps: [[{ kind: "item", itemId: "vitalitate" }]] });
    const before = p1.maxHp;
    expect(chooseUpgrade(state, "p1", 0)).toBe(true);
    expect(p1.maxHp).toBeGreaterThan(before);
    expect(p1.hp).toBe(0);
  });

  it("shoves the horde back on a Co-op level-up, but not in Solo where the game pauses", () => {
    for (const solo of [true, false]) {
      const state = createRunState("wave", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: solo });
      const p1 = state.players.p1!;
      p1.invulnTimer = 5;
      for (let i = 0; i < 600 && state.enemies.length === 0; i++) stepSimulation(state, { p1: idleInput(i + 1) }, 1 / 60);
      const e = state.enemies[0]!;
      state.enemies = [e];
      e.x = p1.x + 3;
      e.z = p1.z;
      state.drops = [{ id: 1, kind: "xp", x: p1.x, z: p1.z, value: 60, age: 0 }];
      stepSimulation(state, { p1: idleInput(999) }, 1 / 60);
      expect(state.teamLevel).toBe(2);
      expect(e.knockVx > 5).toBe(!solo);
      expect(e.stunTimer > 0.5).toBe(!solo);
    }
  });

  it("gives fast enemies momentum, so they overshoot a sharp turn", () => {
    const state = createRunState("inertia", [{ id: "p1", name: "P1" }]);
    const p1 = state.players.p1!;
    const e = (() => {
      for (let i = 0; i < 60 * 70; i++) {
        p1.invulnTimer = 5;
        stepSimulation(state, { p1: idleInput(i + 1) }, 1 / 60);
        const found = state.enemies.find((x) => x.kind === "paparazzi");
        if (found) return found;
      }
      throw new Error("no paparazzi");
    })();
    state.enemies = [e];
    e.x = p1.x;
    e.z = p1.z - 12;
    e.steerX = 0;
    e.steerZ = e.speed;
    e.stunTimer = 0;
    p1.x += 12;
    p1.z = e.z;
    stepSimulation(state, { p1: idleInput(9999) }, 1 / 60);
    expect(e.vz).toBeGreaterThan(e.speed * 0.9);
    expect(e.vx).toBeLessThan(e.speed * 0.1);
  });
});

describe("Platforms", () => {
  const template = (() => {
    const s = createRunState("platform-template", [{ id: "p1", name: "P1" }]);
    for (let i = 0; i < 900 && !s.enemies.some((e) => e.kind === "reporter"); i++) stepSimulation(s, { p1: idleInput(i + 1) }, 1 / 60);
    return structuredClone(s.enemies.find((e) => e.kind === "reporter")!);
  })();
  /** A quiet arena: no spawns, one player with the given platform, reporters where asked. */
  function arena(platform: PlatformId | null, foes: { x: number; z?: number; hp?: number; kind?: EnemyKind }[]) {
    const state = createRunState("arena", [{ id: "p1", name: "P1" }]);
    state.spawnAccumulator = -1e9;
    state.nextNewsAtSec = 1e9;
    const p1 = state.players.p1!;
    p1.platform = platform;
    state.enemies = foes.map((f, i) => ({ ...structuredClone(template), id: 5000 + i, kind: f.kind ?? "reporter", x: f.x, z: f.z ?? 0, hp: f.hp ?? 1e6, maxHp: 1e6, speed: 0 }));
    let seq = 0;
    const step = (over: Partial<PlayerInput> = {}) => stepSimulation(state, { p1: idleInput(++seq, over) }, 1 / 60);
    return { state, p1, step, foes: state.enemies };
  }
  /** Damage of one Special on a single enemy 3 u away. */
  const specialDamage = (platform: PlatformId | null, meter = 0, crowd = 1) => {
    const a = arena(platform, Array.from({ length: crowd }, (_, i) => ({ x: 3, z: i * 0.01 })));
    a.p1.platformMeter = meter;
    a.step({ megaphone: true });
    return 1e6 - a.foes[0]!.hp;
  };

  it("offers everyone 3 platforms at team level 3, the same ones for the same seed, and only once", () => {
    const run = () => {
      const state = createRunState("offer", [{ id: "p1", name: "P1" }], { pauseOnLevelUp: true });
      const p1 = state.players.p1!;
      p1.invulnTimer = 99;
      let seq = 0;
      const level = () => {
        state.enemies = [];
        state.drops = [{ id: 1, kind: "xp", x: p1.x, z: p1.z, value: state.xpToNext, age: 0 }];
        stepSimulation(state, { p1: idleInput(++seq) }, 1 / 60);
        const head = p1.pendingLevelUps[0]!;
        expect(chooseUpgrade(state, "p1", 0)).toBe(true);
        return head;
      };
      return { state, p1, level };
    };
    const a = run();
    expect(a.level().every((c) => c.kind === "item")).toBe(true);
    const offer = a.level();
    expect(offer.map((c) => c.kind)).toEqual(["platform", "platform", "platform"]);
    expect(a.p1.platform).toBe(offer[0]!.kind === "platform" ? offer[0]!.platformId : null);
    expect(isChoiceEligible(a.p1, offer[1]!)).toBe(false);
    expect(a.level().every((c) => c.kind === "item")).toBe(true);

    const b = run();
    b.level();
    expect(b.level()).toEqual(offer);

    a.state.phase = "stageclear";
    const kept = a.p1.platform;
    advanceStage(a.state);
    expect(a.p1.platform).toBe(kept);
    expect(a.p1.platformMeter).toBe(0);
  });

  it("Baricada: standing hits harder, takes half and shoves the horde; running loses it all", () => {
    expect(specialDamage("baricada", 1)).toBeGreaterThan(specialDamage(null) * 2);
    expect(specialDamage("baricada", 0)).toBeLessThan(specialDamage(null) * 0.6);

    const a = arena("baricada", [{ x: 3 }, { x: BARICADA_SHOVE_RADIUS + 4 }]);
    a.p1.invulnTimer = 99;
    for (let i = 0; i < 60; i++) a.step();
    expect(a.p1.platformMeter).toBe(1);
    expect(a.foes[0]!.x).toBeGreaterThan(3.5);
    expect(a.foes[1]!.x).toBeLessThan(BARICADA_SHOVE_RADIUS + 4.3);

    const hit = (meter: number) => {
      const b = arena("baricada", [{ x: 0.5, kind: "cocalar" }]);
      b.foes[0]!.damage = 10;
      b.p1.invulnTimer = 0;
      b.p1.platformMeter = meter;
      b.p1.platformTimer = 9;
      b.step();
      return b.p1.maxHp - b.p1.hp;
    };
    expect(hit(1)).toBeLessThan(hit(0) * 0.6);

    for (let i = 0; i < 60; i++) a.step({ moveX: 1 });
    expect(a.p1.platformMeter).toBe(0);
  });

  it("Baia de mulțime: strong up close, weak from afar, and healed by whoever falls nearby", () => {
    const shot = (platform: PlatformId | null, x: number) => {
      const a = arena(platform, [{ x }]);
      for (let i = 0; i < 40; i++) a.step({ fire: i === 0, aimX: 20 });
      return 1e6 - a.foes[0]!.hp;
    };
    expect(shot("baie", 3)).toBeGreaterThan(shot(null, 3) * 1.8);
    expect(shot("baie", 13)).toBeLessThan(shot(null, 13) * 0.5);

    const a = arena("baie", [{ x: 3, hp: 1 }]);
    a.p1.hp = 50;
    a.step({ megaphone: true });
    const near = a.p1.hp;
    const b = arena(null, [{ x: 3, hp: 1 }]);
    b.p1.hp = 50;
    b.step({ megaphone: true });
    expect(near).toBeGreaterThan(b.p1.hp + 0.5);
  });

  it("Tribunul: the Special grows with the crowd and recharges from hits; everything else is weak", () => {
    expect(specialDamage("tribun", 0, 10) / specialDamage(null)).toBeCloseTo(tribunSpecialMult(10), 1);
    expect(specialDamage("tribun", 0, 10)).toBeGreaterThan(specialDamage("tribun", 0, 1) * 1.7);

    const cooldownAfterHits = (platform: PlatformId | null) => {
      const a = arena(platform, [{ x: 2 }]);
      a.p1.items.coruptia = 5;
      a.p1.megaphoneCooldown = 6;
      for (let i = 0; i < 60; i++) a.step();
      return { cd: a.p1.megaphoneCooldown, dealt: 1e6 - a.foes[0]!.hp };
    };
    const tribun = cooldownAfterHits("tribun");
    const plain = cooldownAfterHits(null);
    expect(tribun.cd).toBeLessThan(plain.cd - 0.1);
    expect(tribun.dealt).toBeLessThan(plain.dealt * 0.5);
  });

  it("Fugarul: charges by running past enemies, not by fleeing, and burns whoever follows", () => {
    const lane = Array.from({ length: 12 }, (_, i) => ({ x: 4 + i * 2.5, z: 2.4 }));
    const graze = arena("fugar", lane);
    const flee = arena("fugar", [{ x: -20 }]);
    for (const a of [graze, flee]) a.p1.invulnTimer = 99;
    for (let i = 0; i < 90; i++) {
      graze.step({ moveX: 1 });
      flee.step({ moveX: 1 });
    }
    expect(graze.p1.platformMeter).toBeGreaterThan(0.8);
    expect(flee.p1.platformMeter).toBe(0);
    expect(graze.state.groundZones.some((z) => z.kind === "trail")).toBe(true);
    expect(flee.state.groundZones).toHaveLength(0);
    expect(graze.foes.some((e) => e.hp < 1e6)).toBe(true);
    for (let i = 0; i < 60; i++) graze.step();
    expect(graze.p1.platformMeter).toBe(0);
  });

  it("sets off one Moțiune Explozivă blast per interval, however many enemies a weapon hits at once", () => {
    const a = arena(null, Array.from({ length: 20 }, (_, i) => ({ x: 2, z: (i - 10) * 0.05 })));
    a.p1.items.coruptia = 5;
    a.p1.items.explosive = 5;
    a.p1.coruptiaCooldown = 0;
    const blasts = (ev: SimEvent[]) => ev.filter((e) => e.kind === "shockwave" && e.color === "#ff7a2f").length;
    expect(blasts(a.step())).toBe(1);
    let total = 1;
    for (let i = 0; i < 59; i++) total += blasts(a.step());
    expect(total).toBeGreaterThanOrEqual(4);
    expect(total).toBeLessThanOrEqual(6);
  });

  it("Imunitate Parlamentară saves the player once per stage", () => {
    const a = arena(null, [{ x: 0.4, kind: "cocalar" }]);
    a.foes[0]!.damage = 1000;
    a.p1.items.vitalitate = 5;
    a.p1.hp = 5;
    a.p1.invulnTimer = 0;
    a.step();
    expect(a.p1.status).toBe("alive");
    expect(a.p1.hp).toBeGreaterThan(50);
    a.p1.hp = 5;
    a.p1.invulnTimer = 0;
    a.step();
    expect(a.p1.status).toBe("downed");
    expect(a.state.phase).toBe("defeat");
  });
});

describe("sprint", () => {
  function run(overrides: Partial<PlayerInput>, ticks: number): { state: RunState; angles: number[] } {
    const state = createRunState("sprint", [{ id: "p1", name: "A" }]);
    const p1 = state.players.p1!;
    const angles: number[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < ticks; i++) {
      state.enemies = [];
      state.spawnAccumulator = -99;
      p1.x = 0;
      p1.z = 0;
      stepSimulation(state, { p1: idleInput(i + 1, { aimX: 0, aimZ: 50, fire: true, ...overrides }) }, 1 / 60);
      for (const pr of state.projectiles) {
        if (seen.has(pr.id)) continue;
        seen.add(pr.id);
        angles.push(Math.atan2(pr.vx, pr.vz));
      }
    }
    return { state, angles };
  }

  it("moves faster, and only while actually moving", () => {
    const walk = run({ moveX: 1 }, 2).state.players.p1!;
    const sprint = run({ moveX: 1, sprint: true }, 2).state.players.p1!;
    expect(sprint.vx / walk.vx).toBeCloseTo(SPRINT_SPEED_MULT, 5);
    expect(sprint.sprintTimer).toBe(SPRINT_SETTLE);
    const still = run({ sprint: true }, 2).state.players.p1!;
    expect(still.vx).toBe(0);
    expect(still.sprintTimer).toBe(0);
  });

  it("throws off every aimed shot, both ways, and settles shortly after", () => {
    const steady = run({ moveX: 1 }, 600).angles;
    expect(steady.length).toBeGreaterThan(20);
    expect(Math.max(...steady.map(Math.abs))).toBeLessThan(0.01);

    const { state, angles } = run({ moveX: 1, sprint: true }, 600);
    expect(Math.min(...angles)).toBeLessThan(-0.2);
    expect(Math.max(...angles)).toBeGreaterThan(0.2);
    expect(Math.max(...angles.map(Math.abs))).toBeLessThanOrEqual(0.36);

    const p1 = state.players.p1!;
    for (let i = 0; i < Math.ceil(SPRINT_SETTLE * 60) + 1; i++) {
      stepSimulation(state, { p1: idleInput(1000 + i, { moveX: 1 }) }, 1 / 60);
    }
    expect(p1.sprintTimer).toBe(0);
  });

  it("leaves weapons that circle the player alone, but makes homing coins steer badly", () => {
    const coins = (sprint: boolean): number => {
      const state = createRunState("coins", [{ id: "p1", name: "A" }]);
      const p1 = state.players.p1!;
      p1.items.bancomat = 1;
      p1.bancomatCooldown = 0;
      state.enemies = [];
      for (let i = 0; i < 600 && state.enemies.length === 0; i++) stepSimulation(state, {}, 1 / 60);
      const foe = state.enemies[0]!;
      Object.assign(foe, { x: p1.x + 12, z: p1.z, hp: 1e6, maxHp: 1e6 });
      state.enemies = [foe];
      p1.bancomatCooldown = 0;
      stepSimulation(state, { p1: idleInput(1, { moveZ: 1, sprint }) }, 1 / 60);
      return state.projectiles.find((pr) => pr.kind === "coin")!.homingTurnRate;
    };
    expect(coins(true)).toBeLessThan(coins(false) * 0.4);
  });
});

describe("character traits", () => {
  const template = (() => {
    const state = createRunState("template", [{ id: "p1", name: "A" }]);
    for (let i = 0; i < 900 && !state.enemies.some((e) => e.kind === "reporter"); i++) stepSimulation(state, {}, 1 / 60);
    return state.enemies.find((e) => e.kind === "reporter")!;
  })();

  function duel(characterId: CharacterId, foes: { x: number; z?: number; hp?: number; damage?: number; kind?: EnemyKind }[]) {
    const state = createRunState("traits", [{ id: "p1", name: "A", characterId }]);
    state.spawnAccumulator = -1e9;
    state.nextNewsAtSec = 1e9;
    state.nextEliteAtSec = 1e9;
    const p1 = state.players.p1!;
    state.enemies = foes.map((f, i) => ({
      ...structuredClone(template),
      id: 7000 + i,
      kind: f.kind ?? "reporter",
      x: f.x,
      z: f.z ?? 0,
      hp: f.hp ?? 5000,
      maxHp: f.hp ?? 5000,
      damage: f.damage ?? 0,
      speed: 0,
    }));
    let seq = 0;
    const step = (over: Partial<PlayerInput> = {}) => stepSimulation(state, { p1: idleInput(++seq, over) }, 1 / 60);
    const foe = (id: number) => state.enemies.find((e) => e.id === 7000 + id);
    return { state, p1, step, foe };
  }

  it("Șoșoacă: every hit she takes brings the Megafon closer", () => {
    const { p1, step } = duel("sosoaca", [{ x: 0.5, damage: 5, kind: "cocalar" }]);
    p1.megaphoneCooldown = 5;
    p1.invulnTimer = 0;
    step();
    expect(p1.hp).toBeLessThan(130);
    expect(p1.megaphoneCooldown).toBeCloseTo(5 - RAGE_PER_HIT - 1 / 60, 5);
  });

  it("Vadim: the press that survives the Tirada switches sides for a while and applauds him", () => {
    const crowd = Array.from({ length: MAX_CONVINCED + 3 }, (_, i) => ({ x: 6 + (i % 3) * 1.6, z: i - 3 }));
    const { state, p1, step } = duel("vadim", crowd);
    p1.hp = 50;
    step({ megaphone: true });
    const converts = state.enemies.filter((e) => (e.convincedTimer ?? 0) > 0);
    expect(converts).toHaveLength(MAX_CONVINCED);
    expect(p1.hp).toBeCloseTo(50 + MAX_CONVINCED * APPLAUSE_HP, 1);

    // They hurt the others; nobody can hurt them, and they do not hurt Vadim
    const others = state.enemies.filter((e) => !(e.convincedTimer ?? 0));
    const before = others.map((e) => e.hp);
    const convertHp = converts.map((e) => e.hp);
    const { hp } = p1;
    for (let i = 0; i < 120; i++) step({ fire: true });
    expect(others.some((e, i) => e.hp < before[i]! - e.maxHp * 0.15)).toBe(true);
    expect(converts.map((e) => e.hp)).toEqual(convertHp);
    expect(p1.hp).toBeGreaterThanOrEqual(hp);

    for (let i = 0; i < CONVINCED_SECONDS * 60; i++) step();
    expect(state.enemies.filter((e) => (e.convincedTimer ?? 0) > 0)).toHaveLength(0);
  });

  it("Vadim: bosses, elites and flying handcuffs do not listen", () => {
    const { state, step } = duel("vadim", [{ x: 4 }, { x: 5, z: 1 }, { x: 5, z: -1 }]);
    state.enemies[0]!.kind = "mediaBoss";
    state.enemies[1]!.kind = "editor";
    state.enemies[2]!.kind = "handcuff";
    step({ megaphone: true });
    expect(state.enemies.some((e) => (e.convincedTimer ?? 0) > 0)).toBe(false);
  });

  it("Băsescu: comes back from two lethal blows per run, not from the third", () => {
    const { state, p1, step } = duel("basescu", [{ x: 0.5, damage: 500, kind: "cocalar" }]);
    const lethal = () => {
      p1.hp = 1;
      p1.invulnTimer = 0;
      p1.suspendedTimer = 0;
      return step({ fire: true });
    };
    lethal();
    expect(p1.status).toBe("alive");
    expect(p1.suspensionsLeft).toBe(1);
    expect(p1.hp).toBe(Math.round(p1.maxHp * SUSPENDED_HP_SHARE));

    // Untouchable and out of office: no shots until the referendum
    const { hp } = p1;
    state.projectiles = [];
    for (let i = 0; i < SUSPENDED_SECONDS * 60 - 5; i++) step({ fire: true });
    expect(p1.hp).toBeGreaterThanOrEqual(hp);
    expect(state.projectiles).toHaveLength(0);
    let back: SimEvent[] = [];
    for (let i = 0; i < 10; i++) back = back.concat(step({ fire: true }));
    expect(back.some((e) => e.kind === "toast" && e.message.includes("REFERENDUM"))).toBe(true);
    expect(state.projectiles.length).toBeGreaterThan(0);

    // A new stage does not hand out new ones
    state.phase = "stageclear";
    advanceStage(state);
    expect(p1.suspensionsLeft).toBe(1);
    state.enemies = [{ ...structuredClone(template), id: 7100, kind: "cocalar", x: p1.x + 0.5, z: p1.z, damage: 500, speed: 0 }];
    state.phase = "playing";
    p1.pendingLevelUps = [];
    lethal();
    expect(p1.suspensionsLeft).toBe(0);
    lethal();
    expect(state.phase).toBe("defeat");
  });
});

describe("the story of a run", () => {
  it("remembers who hurt you last and what each weapon did", () => {
    const state = createRunState("story", [{ id: "p1", name: "A" }]);
    for (let i = 0; i < 900 && state.enemies.length === 0; i++) stepSimulation(state, {}, 1 / 60);
    const foe = { ...state.enemies[0]!, kind: "cocalar" as const, hp: 1000, maxHp: 1000, damage: 5, speed: 0 };
    const p1 = state.players.p1!;
    state.enemies = [Object.assign(foe, { x: p1.x + 0.5, z: p1.z })];
    state.spawnAccumulator = -1e9;
    p1.damageBy = {};
    p1.invulnTimer = 0;
    p1.items.coruptia = 1;
    p1.coruptiaCooldown = 0;
    stepSimulation(state, { p1: idleInput(1) }, 1 / 60);
    expect(p1.hurtBy).toBe("cocalar");
    expect(p1.damageBy.coruptia).toBeCloseTo(1000 - state.enemies[0]!.hp, 5);

    // never more than the enemy had left
    state.enemies[0]!.hp = 1;
    p1.coruptiaCooldown = 0;
    const before = p1.damageBy.coruptia!;
    stepSimulation(state, { p1: idleInput(2) }, 1 / 60);
    expect(p1.damageBy.coruptia! - before).toBe(1);
  });
});
