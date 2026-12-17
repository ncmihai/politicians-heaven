import "./style.css";
import { ENEMY_ARCHETYPES, getStageConfig } from "./game/director";
import { DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings, type GameSettings } from "./game/settings";
import {
  advanceStage,
  chestCostForPlayer,
  chooseUpgrade,
  createRunState,
  stepSimulation,
} from "./game/simulation";
import type { CharacterId, PlayerInput, RunState, SimEvent, SoundName } from "./game/types";
import { sampleBiomeAtWorld } from "./game/worldGen";
import type { LobbySnapshot } from "./net/protocol";
import { RoomClient } from "./net/roomClient";
import {
  applySnapshot,
  createCoopSyncState,
  recordLocalInput,
  resetCoopSync,
  shouldSendCoopInput,
  stepCoopInterpolation,
  stepCoopPrediction,
} from "./net/sync";
import { SoundEngine } from "./render/audio";
import { createBearRig, disposeBearRig, updateBearRig, type BearRig } from "./render/bearModel";
import { createBossRig, disposeBossRig, updateBossRig, type BossRig } from "./render/bossModels";
import { createCharacterRig, disposeCharacterRig, updateCharacterRig, type CharacterRig } from "./render/characterModels";
import { ChunkRenderer } from "./render/chunkRenderer";
import { createHandcuffRig, disposeHandcuffRig, updateHandcuffRig, type HandcuffRig } from "./render/handcuffModel";
import {
  HudController,
  type CompassInfo,
  type DownedIndicator,
  type ThreatBleed,
} from "./render/hud";
import { createIliescuRig, disposeIliescuRig, updateIliescuRig, type IliescuRig } from "./render/iliescuModel";
import { createJournalistRig, updateJournalistRig, type JournalistRig } from "./render/journalistModels";
import { MenuUi, type MenuScreen } from "./render/menuUi";
import { GameScene, type CameraMode } from "./render/scene";
import { VfxRenderer } from "./render/vfx";

const SOLO_PLAYER_ID = "p1";
const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;
const MAX_SUBSTEPS = 4;
const REMOTE_SFX_CULL_DIST = 24;
const DISTANT_CULL_SOUNDS = new Set<SoundName>(["hitConfirm", "nerf", "holy", "coin", "bearRoar", "handcuffFuse", "flash"]);

const canvas = document.getElementById("game") as HTMLCanvasElement;
const hudRoot = document.getElementById("hud-root") as HTMLDivElement;

const gameScene = new GameScene(canvas);
const chunkRenderer = new ChunkRenderer(gameScene.scene);
const vfx = new VfxRenderer(gameScene.scene, hudRoot);
const audio = new SoundEngine();

const playerRigs = new Map<string, CharacterRig>();
type EnemyRig = JournalistRig | HandcuffRig | BossRig | IliescuRig | BearRig;
const enemyRigs = new Map<number, EnemyRig>();

let settings: GameSettings = loadSettings();
let screen: MenuScreen = "main";
let sessionMode: "solo" | "coop" = "solo";
let localPlayerId = SOLO_PLAYER_ID;
let hostId = SOLO_PLAYER_ID;
let settingsOpen = false;
let codexOpen = false;
let localPauseOpen = false;
let activeRoom: LobbySnapshot | null = null;
const coopSync = createCoopSyncState();
let lastSentInput: PlayerInput | null = null;
let ticksSinceInputSend = 0;

let selectedCharacter: CharacterId = "sosoaca";
let currentSeed = String(Math.floor(100000 + Math.random() * 899999));
let state: RunState = createRunState(currentSeed, [
  { id: SOLO_PLAYER_ID, name: settings.playerName, characterId: selectedCharacter },
]);

const keys = new Set<string>();
let cameraMode: CameraMode = settings.defaultCamera;
let tpsYaw = 0;
let tpsPitch = 0.56;
let tpsTargetLocked = false;
let intentionalUnlock = false;
let lastAutoPauseAt = 0;
let autoFire = settings.defaultAutoFire;
let mouseDownLeft = false;
let mouseClientX = window.innerWidth * 0.5;
let mouseClientY = window.innerHeight * 0.5;
let queuedMegaphone = false;
let queuedDash = false;
let queuedInteract = false;
let queuedCard: 0 | 1 | 2 | undefined;
let inputSeq = 0;

audio.setVolume(settings.masterVolume);
audio.setMuted(settings.muted);
gameScene.setScreenShakeEnabled(settings.screenShake);
gameScene.updateAtmosphere("plaza", 1, cameraMode, 0, settings.atmosphericFog, true);

function disposeEnemyRig(rig: EnemyRig): void {
  gameScene.scene.remove(rig.root);
  if (rig.kind === "iliescu") disposeIliescuRig(rig);
  else if (rig.kind === "bear") disposeBearRig(rig);
  else if (rig.kind === "handcuff") disposeHandcuffRig(rig);
  else if (rig.kind === "mediaBoss" || rig.kind === "justiceBoss") disposeBossRig(rig);
}

function clearEnemyRigs(): void {
  for (const rig of enemyRigs.values()) disposeEnemyRig(rig);
  enemyRigs.clear();
}

function clearRigs(): void {
  for (const rig of playerRigs.values()) {
    gameScene.scene.remove(rig.root);
    disposeCharacterRig(rig);
  }
  playerRigs.clear();
  clearEnemyRigs();
  vfx.clear();
}

function clearTransientInputs(): void {
  keys.clear();
  mouseDownLeft = false;
  queuedMegaphone = false;
  queuedDash = false;
  queuedInteract = false;
  queuedCard = undefined;
}

function isPointerLocked(): boolean {
  return document.pointerLockElement === canvas;
}

function requestTpsLock(): void {
  try {
    void Promise.resolve(canvas.requestPointerLock?.()).catch(() => {
      // Pointer lock may require a fresh user gesture or wait out Chromium's post-Esc cooldown
    });
  } catch {
    // Pointer lock may require a fresh user gesture in some browsers
  }
}

function releaseTpsLock(): void {
  if (isPointerLocked()) {
    intentionalUnlock = true;
    document.exitPointerLock?.();
  }
}

function applyRunDefaults(): void {
  cameraMode = settings.defaultCamera;
  autoFire = settings.defaultAutoFire;
  tpsYaw = 0;
  tpsPitch = 0.56;
  tpsTargetLocked = false;
  hud.setAutoFire(autoFire);
  hud.setMuted(settings.muted);
  hud.setCameraMode(cameraMode, isPointerLocked(), false);
}

function resetPreviewWorld(seedInput: string): void {
  currentSeed = seedInput.trim() || String(Math.floor(100000 + Math.random() * 899999));
  clearTransientInputs();
  releaseTpsLock();
  clearRigs();
  chunkRenderer.reset();
  resetCoopSync(coopSync);
  lastSentInput = null;
  ticksSinceInputSend = 0;
  sessionMode = "solo";
  localPlayerId = SOLO_PLAYER_ID;
  hostId = SOLO_PLAYER_ID;
  localPauseOpen = false;
  applyRunDefaults();
  gameScene.setStageTheme(1);
  gameScene.resetCamera(0, 0);
  state = createRunState(
    currentSeed,
    [{ id: SOLO_PLAYER_ID, name: settings.playerName, characterId: selectedCharacter }],
    { pauseOnLevelUp: true },
  );
  if (state.players[SOLO_PLAYER_ID]) {
    state.players[SOLO_PLAYER_ID]!.yaw = 0;
    // makePlayer starts with invulnTimer=1.0; zero it so the static menu preview never blinks at 22 Hz
    state.players[SOLO_PLAYER_ID]!.invulnTimer = 0;
  }
  menuUi.setSeed(currentSeed);
  hud.setMode("menu");
  hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
  syncEntities(0, 0);
}

function startSoloRun(seedInput: string): void {
  currentSeed = seedInput.trim() || String(Math.floor(100000 + Math.random() * 899999));
  clearTransientInputs();
  clearRigs();
  chunkRenderer.reset();
  resetCoopSync(coopSync);
  roomClient.disconnect();
  activeRoom = null;
  sessionMode = "solo";
  localPlayerId = SOLO_PLAYER_ID;
  hostId = SOLO_PLAYER_ID;
  localPauseOpen = false;
  settingsOpen = false;
  codexOpen = false;
  screen = "game";
  applyRunDefaults();
  gameScene.setStageTheme(1);
  gameScene.resetCamera(0, 0);
  state = createRunState(
    currentSeed,
    [{ id: SOLO_PLAYER_ID, name: settings.playerName, characterId: selectedCharacter }],
    { pauseOnLevelUp: true },
  );
  menuUi.setSeed(currentSeed);
  menuUi.setScreen("game");
  menuUi.setSettingsOpen(false);
  menuUi.setCodexOpen(false);
  hud.setMode("game");
  hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
  if (cameraMode === "tps") requestTpsLock();
  syncEntities(0, 0);
}

function navigate(next: "main" | "single" | "multi"): void {
  if (activeRoom && (next === "main" || next === "single")) {
    roomClient.send({ type: "leave_room" });
    activeRoom = null;
    menuUi.setLobby(null, null);
  }
  if (screen === "game") {
    resetPreviewWorld(currentSeed);
  }
  screen = next;
  menuUi.setError(null);
  menuUi.setScreen(next);
  hud.setMode("menu");
  if (next === "multi") {
    roomClient.connect();
  } else {
    roomClient.disconnect();
  }
}

function applySettingsPatch(patch: Partial<GameSettings>): void {
  settings = sanitizeSettings({ ...settings, ...patch });
  saveSettings(settings);
  audio.setVolume(settings.masterVolume);
  audio.setMuted(settings.muted);
  hud.setMuted(settings.muted);
  gameScene.setScreenShakeEnabled(settings.screenShake);
  if (!settings.threatBleed) {
    hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
  }
  if (patch.defaultCamera !== undefined && patch.defaultCamera !== cameraMode) {
    cameraMode = patch.defaultCamera;
    if (cameraMode === "iso") {
      releaseTpsLock();
    } else {
      const local = state.players[localPlayerId];
      tpsYaw = local ? local.yaw : 0;
      tpsPitch = 0.56;
    }
    hud.setCameraMode(cameraMode, isPointerLocked(), false);
  }
  if (patch.defaultAutoFire !== undefined && patch.defaultAutoFire !== autoFire) {
    autoFire = patch.defaultAutoFire;
    hud.setAutoFire(autoFire);
  }
  if (patch.atmosphericFog !== undefined) {
    const local = state.players[localPlayerId];
    const inMenu = screen !== "game";
    const biome = !inMenu && local ? sampleBiomeAtWorld(state.seed, local.x, local.z) : "plaza";
    gameScene.updateAtmosphere(biome, inMenu ? 1 : state.stage, cameraMode, 0, settings.atmosphericFog, inMenu);
  }
  menuUi.setSettings(settings);
}

function openCodex(): void {
  codexOpen = true;
  if (screen === "game") {
    const lp = state.players[localPlayerId];
    menuUi.setCodexOpen(true, lp ? { items: lp.items, synergies: lp.synergies } : null);
    releaseTpsLock();
  } else {
    menuUi.setCodexOpen(true, null);
  }
}

function closeCodex(): void {
  codexOpen = false;
  menuUi.setCodexOpen(false);
}

function openSettings(): void {
  settingsOpen = true;
  menuUi.setSettings(settings);
  menuUi.setSettingsOpen(true);
  if (screen === "game") releaseTpsLock();
}

function closeSettings(): void {
  settingsOpen = false;
  menuUi.setSettingsOpen(false);
}

function leaveCoopRoom(returnTo: "multi" | "main"): void {
  roomClient.send({ type: "leave_room" });
  activeRoom = null;
  menuUi.setLobby(null, null);
  settingsOpen = false;
  codexOpen = false;
  menuUi.setSettingsOpen(false);
  menuUi.setCodexOpen(false);
  resetPreviewWorld(currentSeed);
  screen = returnTo;
  menuUi.setScreen(returnTo);
  if (returnTo === "multi") {
    roomClient.connect();
    roomClient.send({ type: "list_rooms" });
  } else {
    roomClient.disconnect();
  }
}

function handleAdvanceStage(): void {
  audio.unlock();
  if (sessionMode === "coop") {
    roomClient.send({ type: "host_action", action: "advance_stage" });
    return;
  }
  const events = advanceStage(state);
  if (events.length === 0) return;
  clearTransientInputs();
  clearEnemyRigs();
  vfx.clear();
  chunkRenderer.reset();
  gameScene.setStageTheme(state.stage);
  gameScene.resetCamera(0, 0);
  hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
  for (const ev of events) {
    if (ev.kind === "toast") hud.pushToast(ev.message, ev.accent);
  }
  audio.play("score");
  syncEntities(0, state.elapsed);
}

function dispatchSimEvents(events: SimEvent[], isCoop: boolean): void {
  if (events.length === 0) return;
  vfx.consumeEvents(events);
  const local = state.players[localPlayerId];
  const hasLocalHit =
    isCoop &&
    Boolean(
      local &&
        events.some(
          (ev) => ev.kind === "damageNumber" && ev.playerHit && Math.hypot(ev.x - local.x, ev.z - local.z) < 2.2,
        ),
    );

  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.kind === "sfx") {
      if (
        isCoop &&
        local &&
        ev.x !== undefined &&
        ev.z !== undefined &&
        DISTANT_CULL_SOUNDS.has(ev.sound) &&
        Math.hypot(ev.x - local.x, ev.z - local.z) > REMOTE_SFX_CULL_DIST
      ) {
        continue;
      }
      audio.play(ev.sound);
    } else if (ev.kind === "shake") {
      if (!isCoop || ev.intensity >= 0.45 || hasLocalHit) {
        gameScene.addShake(ev.intensity);
      }
    } else if (ev.kind === "toast") {
      if (!ev.playerId || ev.playerId === localPlayerId) {
        hud.pushToast(ev.message, ev.accent);
      }
    }
  }
}

const roomClient = new RoomClient({
  onStatusChange(status, latencyMs) {
    menuUi.setConnectionStatus(status, roomClient.getHostLabel(), latencyMs);
  },
  onMessage(msg) {
    if (msg.type === "room_list") {
      menuUi.setRooms(msg.rooms);
      return;
    }
    if (msg.type === "room_state") {
      const wasInGame = screen === "game";
      if (wasInGame) {
        resetPreviewWorld(msg.room.seed);
      }
      activeRoom = msg.room;
      localPlayerId = msg.youId;
      hostId = msg.room.hostId;
      screen = "lobby";
      settingsOpen = false;
      codexOpen = false;
      menuUi.setSettingsOpen(false);
      menuUi.setCodexOpen(false);
      menuUi.setError(null);
      menuUi.setLobby(msg.room, msg.youId);
      menuUi.setScreen("lobby");
      hud.setMode("menu");
      return;
    }
    if (msg.type === "game_started") {
      audio.unlock();
      clearTransientInputs();
      clearRigs();
      chunkRenderer.reset();
      resetCoopSync(coopSync);
      sessionMode = "coop";
      localPlayerId = msg.youId;
      hostId = msg.snapshot.hostId;
      localPauseOpen = false;
      settingsOpen = false;
      codexOpen = false;
      lastSentInput = null;
      ticksSinceInputSend = 0;
      inputSeq = 0;
      screen = "game";
      applyRunDefaults();
      state = createRunState(msg.snapshot.baseSeedLabel, [], { pauseOnLevelUp: false });
      applySnapshot(state, coopSync, msg.snapshot, localPlayerId);
      const lp = state.players[localPlayerId];
      gameScene.setStageTheme(state.stage);
      gameScene.resetCamera(lp?.x ?? 0, lp?.z ?? 0);
      menuUi.setScreen("game");
      menuUi.setSettingsOpen(false);
      menuUi.setCodexOpen(false);
      hud.setMode("game");
      hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
      if (cameraMode === "tps") requestTpsLock();
      syncEntities(0, state.elapsed);
      audio.play("score");
      return;
    }
    if (msg.type === "snapshot") {
      if (screen !== "game" || sessionMode !== "coop") return;
      hostId = msg.snapshot.hostId;
      const res = applySnapshot(state, coopSync, msg.snapshot, localPlayerId);
      if (!res.accepted) return;
      if (state.phase !== "playing" || res.stageChanged) {
        localPauseOpen = false;
      }
      if (res.stageChanged) {
        clearTransientInputs();
        clearEnemyRigs();
        vfx.clear();
        chunkRenderer.reset();
        const lp = state.players[localPlayerId];
        gameScene.setStageTheme(state.stage);
        gameScene.resetCamera(lp?.x ?? 0, lp?.z ?? 0);
        hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
        audio.play("score");
      }
      if (res.pendingDropped) {
        audio.play("powerup");
      }
      dispatchSimEvents(msg.events, true);
      return;
    }
    if (msg.type === "error") {
      if (screen === "game") {
        hud.pushToast(msg.message, "#ff6b6b");
      } else if (msg.code === "ROOM_EXPIRED" && screen === "lobby") {
        activeRoom = null;
        menuUi.setLobby(null, null);
        screen = "multi";
        menuUi.setScreen("multi");
        menuUi.setError(msg.message);
      } else {
        menuUi.setError(msg.message);
      }
    }
  },
  onUnexpectedClose() {
    if (screen === "game" && sessionMode === "coop") {
      activeRoom = null;
      menuUi.setLobby(null, null);
      settingsOpen = false;
      codexOpen = false;
      menuUi.setSettingsOpen(false);
      menuUi.setCodexOpen(false);
      resetPreviewWorld(currentSeed);
      screen = "multi";
      menuUi.setScreen("multi");
      menuUi.setError("Conexiunea la server a fost pierdută.");
    } else if (screen === "lobby") {
      activeRoom = null;
      menuUi.setLobby(null, null);
      screen = "multi";
      menuUi.setScreen("multi");
      menuUi.setError("Conexiunea la server a fost pierdută.");
    }
  },
});

const hud = new HudController(hudRoot, {
  onPickCard(cardIndex) {
    audio.unlock();
    if (sessionMode === "coop") {
      queuedCard = cardIndex;
      return;
    }
    if (chooseUpgrade(state, localPlayerId, cardIndex)) {
      audio.play("powerup");
      if (state.phase === "playing" && cameraMode === "tps") requestTpsLock();
    }
  },
  onResume() {
    audio.unlock();
    closeCodex();
    closeSettings();
    if (sessionMode === "coop") {
      localPauseOpen = false;
      if (state.phase === "playing" && cameraMode === "tps") requestTpsLock();
      return;
    }
    if (state.phase === "paused") {
      state.phase = "playing";
      if (cameraMode === "tps") requestTpsLock();
    }
  },
  onOpenSettings: openSettings,
  onOpenCodex: openCodex,
  onAdvanceStage: handleAdvanceStage,
  onMenu() {
    audio.unlock();
    closeCodex();
    closeSettings();
    if (sessionMode === "coop") {
      leaveCoopRoom("main");
      return;
    }
    resetPreviewWorld(currentSeed);
    screen = "main";
    menuUi.setScreen("main");
  },
  onLeaveRoom() {
    audio.unlock();
    leaveCoopRoom("multi");
  },
  onReturnLobby() {
    audio.unlock();
    if (sessionMode === "coop") {
      roomClient.send({ type: "host_action", action: "return_lobby" });
    }
  },
  onRestartSameSeed() {
    audio.unlock();
    if (sessionMode === "coop") {
      roomClient.send({ type: "host_action", action: "restart_same_seed" });
      return;
    }
    startSoloRun(currentSeed);
    audio.play("score");
  },
  onNewRun() {
    audio.unlock();
    if (sessionMode === "coop") {
      roomClient.send({ type: "host_action", action: "new_run" });
      return;
    }
    const freshSeed = String(Math.floor(100000 + Math.random() * 899999));
    startSoloRun(freshSeed);
    audio.play("score");
  },
  onToggleMute() {
    audio.unlock();
    const muted = audio.toggleMute();
    settings = sanitizeSettings({ ...settings, muted });
    saveSettings(settings);
    hud.setMuted(muted);
    menuUi.setSettings(settings);
  },
  onToggleAutoFire() {
    audio.unlock();
    toggleAutoFire();
  },
  onToggleCamera() {
    audio.unlock();
    toggleCameraMode();
  },
  onTogglePause: togglePause,
});

const menuUi = new MenuUi(hudRoot, currentSeed, settings, {
  onNavigate: navigate,
  onSelectCharacter(id) {
    selectedCharacter = id;
    if (screen !== "game") {
      const keepScreen = screen;
      const keepRoom = activeRoom;
      const keepLocal = localPlayerId;
      const keepHost = hostId;
      resetPreviewWorld(currentSeed);
      screen = keepScreen;
      activeRoom = keepRoom;
      localPlayerId = keepRoom ? keepLocal : SOLO_PLAYER_ID;
      hostId = keepRoom ? keepHost : SOLO_PLAYER_ID;
      menuUi.setScreen(keepScreen);
    }
    if (screen === "lobby") {
      roomClient.send({ type: "set_character", characterId: id });
    }
  },
  onSeedChange(seedInput) {
    if (screen === "single") {
      resetPreviewWorld(seedInput);
      screen = "single";
      menuUi.setScreen("single");
    }
  },
  onStartSolo(seedInput) {
    audio.unlock();
    startSoloRun(seedInput);
    audio.play("score");
  },
  onSettingsChange: applySettingsPatch,
  onResetSettings() {
    applySettingsPatch({ ...DEFAULT_SETTINGS });
  },
  onOpenSettings: openSettings,
  onCloseSettings: closeSettings,
  onOpenCodex: openCodex,
  onCloseCodex: closeCodex,
  onRetryConnect() {
    menuUi.setError(null);
    roomClient.retry();
  },
  onRefreshRooms() {
    roomClient.send({ type: "list_rooms" });
  },
  onCreateRoom(opts) {
    menuUi.setError(null);
    roomClient.send({
      type: "create_room",
      playerName: settings.playerName,
      characterId: selectedCharacter,
      roomName: opts.roomName || undefined,
      isPublic: opts.isPublic,
      seed: opts.seed || undefined,
    });
  },
  onJoinRoom(code) {
    menuUi.setError(null);
    roomClient.send({
      type: "join_room",
      code,
      playerName: settings.playerName,
      characterId: selectedCharacter,
    });
  },
  onLeaveRoom() {
    leaveCoopRoom("multi");
  },
  onToggleReady() {
    const me = activeRoom?.members.find((m) => m.id === localPlayerId);
    if (!me || me.isHost) return;
    roomClient.send({ type: "set_ready", ready: !me.ready });
  },
  onLobbySeedChange(seed) {
    if (activeRoom && activeRoom.hostId === localPlayerId) {
      roomClient.send({ type: "set_seed", seed });
    }
  },
  onStartCoop() {
    menuUi.setError(null);
    roomClient.send({ type: "start_game" });
  },
});

menuUi.setConnectionStatus(roomClient.getStatus(), roomClient.getHostLabel(), roomClient.getLatencyMs());

function togglePause(): void {
  if (screen !== "game") return;
  if (sessionMode === "coop") {
    // Multiplayer NEVER pauses the server or state.phase — toggle local overlay only
    if (state.phase !== "playing") return;
    localPauseOpen = !localPauseOpen;
    if (localPauseOpen) {
      clearTransientInputs();
      releaseTpsLock();
    } else if (cameraMode === "tps") {
      requestTpsLock();
    }
    return;
  }
  if (state.phase === "playing") {
    state.phase = "paused";
    releaseTpsLock();
  } else if (state.phase === "paused") {
    state.phase = "playing";
    if (cameraMode === "tps") requestTpsLock();
  }
}

function toggleCameraMode(): void {
  if (cameraMode === "iso") {
    cameraMode = "tps";
    const local = state.players[localPlayerId];
    tpsYaw = local ? local.yaw : 0;
    tpsPitch = 0.56;
    if (screen === "game" && state.phase === "playing" && !localPauseOpen && !settingsOpen && !codexOpen) {
      requestTpsLock();
    }
    hud.pushToast("Cameră: 3rd-Person Shooter (V revine la Izometric)", "#ff8c42");
  } else {
    cameraMode = "iso";
    releaseTpsLock();
    hud.pushToast("Cameră: Izometric Top-Down (V pentru 3rd-Person)", "#ffd166");
  }
  hud.setCameraMode(cameraMode, isPointerLocked(), false);
}

function toggleAutoFire(): void {
  autoFire = !autoFire;
  hud.setAutoFire(autoFire);
  hud.pushToast(autoFire ? "Auto-Foc: PORNIT (trage spre cursor)" : "Auto-Foc: OPRIT (Click stânga pentru foc)", "#ffd166");
}

function computeThreatBleed(elapsed: number): ThreatBleed {
  const local = state.players[localPlayerId];
  if (!settings.threatBleed || !local || local.status !== "alive" || state.phase !== "playing") {
    return { bottom: 0, bottomLeft: 0, bottomRight: 0 };
  }
  const fx = cameraMode === "tps" ? Math.sin(tpsYaw) : -Math.SQRT1_2;
  const fz = cameraMode === "tps" ? Math.cos(tpsYaw) : -Math.SQRT1_2;
  const rx = -fz;
  const rz = fx;
  const maxDist = cameraMode === "tps" ? 11.5 : 8.5;

  let bottom = 0;
  let bottomLeft = 0;
  let bottomRight = 0;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    if (e.hp <= 0 || e.territorialState === "idle") continue;
    const dx = e.x - local.x;
    const dz = e.z - local.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.01 || dist > maxDist) continue;

    const ux = dx / dist;
    const uz = dz / dist;
    const dotFwd = ux * fx + uz * fz;
    const dotRight = ux * rx + uz * rz;
    if (dotFwd > 0.32) continue;

    const prox = Math.pow(1 - dist / maxDist, 1.25);
    if (dotFwd < -0.18 && Math.abs(dotRight) < 0.78) bottom = Math.max(bottom, prox);
    if (dotRight <= -0.15) bottomLeft = Math.max(bottomLeft, prox * Math.min(1, -dotRight + 0.35));
    if (dotRight >= 0.15) bottomRight = Math.max(bottomRight, prox * Math.min(1, dotRight + 0.35));
  }

  const pulse = 0.84 + Math.sin(elapsed * 10) * 0.16;
  return {
    bottom: Math.min(1, bottom * pulse),
    bottomLeft: Math.min(1, bottomLeft * pulse),
    bottomRight: Math.min(1, bottomRight * pulse),
  };
}

function resolveTpsAim(playerX: number, playerZ: number): { x: number; z: number; locked: boolean } {
  const base = gameScene.crosshairToAimPlane(playerX, playerZ, tpsYaw);
  const dx = base.x - playerX;
  const dz = base.z - playerZ;
  const rayLen = Math.hypot(dx, dz) || 1;
  const ux = dx / rayLen;
  const uz = dz / rayLen;

  let bestScore = Infinity;
  let bestX = base.x;
  let bestZ = base.z;
  let locked = false;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    if (e.hp <= 0 || e.territorialState === "idle") continue;
    const ex = e.x - playerX;
    const ez = e.z - playerZ;
    const along = ex * ux + ez * uz;
    if (along < 1.0 || along > 30) continue;
    const perp = Math.abs(ex * -uz + ez * ux);
    const maxPerp = 1.65 + e.radius + along * 0.05;
    if (perp <= maxPerp) {
      const score = perp * 3 + along * 0.15;
      if (score < bestScore) {
        bestScore = score;
        bestX = e.x;
        bestZ = e.z;
        locked = true;
      }
    }
  }
  return { x: bestX, z: bestZ, locked };
}

function syncEntities(dt: number, elapsed: number): void {
  chunkRenderer.sync(state.activeChunks, state.openedChestIds, state.teleporter, elapsed);

  const livePlayers = new Set(state.playerOrder);
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) continue;
    const wantName = screen === "game" && sessionMode === "coop" && pid !== localPlayerId ? p.name : undefined;
    let rig = playerRigs.get(pid);
    if (rig && (rig.characterId !== p.characterId || rig.nameplateText !== wantName)) {
      gameScene.scene.remove(rig.root);
      disposeCharacterRig(rig);
      rig = undefined;
    }
    if (!rig) {
      rig = createCharacterRig(p.characterId, p.accentColor, wantName);
      gameScene.scene.add(rig.root);
      playerRigs.set(pid, rig);
    }
    updateCharacterRig(rig, p, dt, elapsed);
  }
  for (const [pid, rig] of playerRigs) {
    if (!livePlayers.has(pid)) {
      gameScene.scene.remove(rig.root);
      disposeCharacterRig(rig);
      playerRigs.delete(pid);
    }
  }

  const liveEnemies = new Set<number>();
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    if (e.hp <= 0) continue;
    liveEnemies.add(e.id);
    let rig = enemyRigs.get(e.id);
    if (rig && rig.kind !== e.kind) {
      disposeEnemyRig(rig);
      rig = undefined;
    }
    if (!rig) {
      if (e.kind === "iliescu") rig = createIliescuRig();
      else if (e.kind === "bear") rig = createBearRig();
      else if (e.kind === "handcuff") rig = createHandcuffRig();
      else if (e.kind === "mediaBoss" || e.kind === "justiceBoss") rig = createBossRig(e.kind);
      else rig = createJournalistRig(e.kind);
      gameScene.scene.add(rig.root);
      enemyRigs.set(e.id, rig);
    }
    switch (rig.kind) {
      case "iliescu":
        updateIliescuRig(rig, e, elapsed);
        break;
      case "bear":
        updateBearRig(rig, e, elapsed);
        break;
      case "handcuff":
        updateHandcuffRig(rig, e, elapsed);
        break;
      case "mediaBoss":
      case "justiceBoss":
        updateBossRig(rig, e, elapsed);
        break;
      default:
        updateJournalistRig(rig, e, elapsed);
        break;
    }
  }
  for (const [eid, rig] of enemyRigs) {
    if (!liveEnemies.has(eid)) {
      disposeEnemyRig(rig);
      enemyRigs.delete(eid);
    }
  }
}

function projectToScreenEdge(
  x: number,
  y: number,
  z: number,
  padX: number,
  padTop: number,
  padBottom: number,
): { onScreen: boolean; screenX: number; screenY: number; angleRad: number } {
  const scr = gameScene.worldToScreen(x, y, z);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (scr.inFront && scr.x >= padX && scr.x <= w - padX && scr.y >= padTop && scr.y <= h - padBottom) {
    return { onScreen: true, screenX: scr.x, screenY: scr.y, angleRad: 0 };
  }
  const cx = w * 0.5;
  const cy = h * 0.5;
  let dx = scr.x - cx;
  let dy = scr.y - cy;
  if (!scr.inFront) {
    dx = -dx;
    dy = -dy;
  }
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const halfW = Math.max(40, cx - padX);
  const halfH = Math.max(40, cy - padTop);
  const tx = Math.abs(ux) > 1e-4 ? halfW / Math.abs(ux) : Infinity;
  const ty = Math.abs(uy) > 1e-4 ? halfH / Math.abs(uy) : Infinity;
  const t = Math.min(tx, ty);
  return {
    onScreen: false,
    screenX: Math.max(padX, Math.min(w - padX, cx + ux * t)),
    screenY: Math.max(padTop, Math.min(h - padBottom, cy + uy * t)),
    angleRad: Math.atan2(uy, ux),
  };
}

function computeCompass(): CompassInfo {
  const local = state.players[localPlayerId];
  const tp = state.teleporter;
  if (!local || state.phase === "victory") {
    return { visible: false, screenX: 0, screenY: 0, angleRad: 0, distanceMeters: 0, activated: tp.activated };
  }
  const dist = Math.hypot(tp.x - local.x, tp.z - local.z);
  const proj = projectToScreenEdge(tp.x, 2.0, tp.z, 95, 85, 150);
  return {
    visible: !proj.onScreen,
    screenX: proj.screenX,
    screenY: proj.screenY,
    angleRad: proj.angleRad,
    distanceMeters: dist,
    activated: tp.activated,
  };
}

function computeDownedAllies(): DownedIndicator[] {
  if (sessionMode !== "coop" || state.phase !== "playing") return [];
  const local = state.players[localPlayerId];
  if (!local) return [];
  const out: DownedIndicator[] = [];
  for (const pid of state.playerOrder) {
    if (pid === localPlayerId) continue;
    const p = state.players[pid];
    if (!p || p.status !== "downed") continue;
    const proj = projectToScreenEdge(p.x, 1.5, p.z, 100, 90, 170);
    if (proj.onScreen) continue;
    out.push({
      id: pid,
      name: p.name,
      accentColor: p.accentColor,
      screenX: proj.screenX,
      screenY: proj.screenY,
      distanceMeters: Math.hypot(p.x - local.x, p.z - local.z),
    });
    if (out.length >= 3) break;
  }
  return out;
}

function computeInteractPrompt(): string | null {
  const local = state.players[localPlayerId];
  if (!local || local.status !== "alive") return null;

  if (!state.teleporter.activated && Math.hypot(local.x - state.teleporter.x, local.z - state.teleporter.z) <= 4.2) {
    const bossName = ENEMY_ARCHETYPES[getStageConfig(state.stage).bossKind].name;
    return `[F] Activează Teleporterul (Cheamă ${bossName})`;
  }

  let bestDist = 3.6;
  let foundChest = false;
  for (const cid of Object.keys(state.chests)) {
    const chest = state.chests[cid]!;
    if (chest.opened) continue;
    const d = Math.hypot(local.x - chest.x, local.z - chest.z);
    if (d <= bestDist) {
      bestDist = d;
      foundChest = true;
    }
  }
  if (foundChest) {
    const cost = chestCostForPlayer(local);
    return local.gold >= cost
      ? `[F] Deschide cufăr — ${cost} aur`
      : `Cufăr (${cost} aur · mai ai nevoie de ${cost - local.gold})`;
  }
  return null;
}

// Input listeners
window.addEventListener("resize", () => gameScene.resize());
window.addEventListener(
  "pointerdown",
  () => {
    if (!audio.isRunning()) audio.unlock();
  },
  { capture: true },
);

window.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement | null;
  const inField = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA"));

  if (e.code === "Escape") {
    if (e.repeat) return;
    if (codexOpen) {
      closeCodex();
      return;
    }
    if (settingsOpen) {
      closeSettings();
      return;
    }
    if (screen === "game" && performance.now() - lastAutoPauseAt > 200) {
      togglePause();
    }
    return;
  }

  if (inField) return;

  audio.unlock();

  if (e.code === "KeyM" && !e.repeat) {
    const muted = audio.toggleMute();
    settings = sanitizeSettings({ ...settings, muted });
    saveSettings(settings);
    hud.setMuted(muted);
    menuUi.setSettings(settings);
    return;
  }

  if (screen !== "game") {
    if (!settingsOpen && !codexOpen && (screen === "single" || screen === "lobby")) {
      if (e.code === "ArrowLeft" && !e.repeat) {
        e.preventDefault();
        menuUi.cycleCharacter(-1);
      } else if (e.code === "ArrowRight" && !e.repeat) {
        e.preventDefault();
        menuUi.cycleCharacter(1);
      }
    }
    return;
  }

  keys.add(e.code);

  if (e.code === "KeyQ" && !e.repeat) {
    toggleAutoFire();
    return;
  }
  if (e.code === "KeyV" && !e.repeat) {
    toggleCameraMode();
    return;
  }

  const canPickCard =
    sessionMode === "solo"
      ? state.phase === "levelup"
      : state.phase === "playing" && !localPauseOpen && !settingsOpen && !codexOpen;
  if (canPickCard) {
    const count = state.players[localPlayerId]?.pendingLevelUps[0]?.length ?? 0;
    if (count > 0) {
      if (e.code === "Digit1" && count >= 1) {
        queuedCard = 0;
        return;
      }
      if (e.code === "Digit2" && count >= 2) {
        queuedCard = 1;
        return;
      }
      if (e.code === "Digit3" && count >= 3) {
        queuedCard = 2;
        return;
      }
    }
  }

  if (localPauseOpen || settingsOpen || codexOpen) return;

  if (e.code === "Space" || e.code === "ShiftLeft" || e.code === "ShiftRight") {
    e.preventDefault();
    queuedDash = true;
  }
  if (e.code === "KeyE") {
    queuedMegaphone = true;
  }
  if (e.code === "KeyF" && !e.repeat) {
    queuedInteract = true;
  }
});

window.addEventListener("keyup", (e) => {
  keys.delete(e.code);
});

window.addEventListener("blur", () => {
  keys.clear();
  mouseDownLeft = false;
});

window.addEventListener("mousemove", (e) => {
  if (
    cameraMode === "tps" &&
    isPointerLocked() &&
    screen === "game" &&
    state.phase === "playing" &&
    !localPauseOpen &&
    !settingsOpen &&
    !codexOpen
  ) {
    tpsYaw -= e.movementX * 0.0026 * settings.mouseSensitivity;
    tpsPitch = Math.max(0.24, Math.min(0.92, tpsPitch + e.movementY * 0.002 * settings.mouseSensitivity));
    return;
  }
  mouseClientX = e.clientX;
  mouseClientY = e.clientY;
});

document.addEventListener("pointerlockchange", () => {
  if (isPointerLocked()) {
    intentionalUnlock = false;
    return;
  }
  if (intentionalUnlock) {
    intentionalUnlock = false;
    return;
  }
  if (cameraMode === "tps" && screen === "game" && state.phase === "playing") {
    if (sessionMode === "coop") {
      localPauseOpen = true;
      clearTransientInputs();
    } else {
      state.phase = "paused";
    }
    lastAutoPauseAt = performance.now();
  }
});

canvas.addEventListener("mousedown", (e) => {
  audio.unlock();
  mouseClientX = e.clientX;
  mouseClientY = e.clientY;
  if (screen !== "game" || state.phase !== "playing" || localPauseOpen || settingsOpen || codexOpen) return;
  if (cameraMode === "tps" && !isPointerLocked()) {
    requestTpsLock();
  }
  if (e.button === 0) mouseDownLeft = true;
  if (e.button === 2) queuedMegaphone = true;
});

window.addEventListener("mouseup", (e) => {
  if (e.button === 0) mouseDownLeft = false;
});

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// Initial world setup for Main Menu preview
resetPreviewWorld(currentSeed);
menuUi.setScreen("main");
menuUi.setSelectedCharacter(selectedCharacter);

let lastTime = performance.now();
let accumulator = 0;
let previewClock = 0;
let lastAimX = 0;
let lastAimZ = 6;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (screen !== "game") {
    previewClock += rawDt;
    const previewPlayer = state.players[SOLO_PLAYER_ID];
    if (previewPlayer) {
      previewPlayer.yaw = 0;
      previewPlayer.invulnTimer = 0;
    }
    gameScene.updateMenuCamera(previewClock, screen === "main" ? "main" : "showcase");
    gameScene.updateAtmosphere("plaza", 1, cameraMode, rawDt, settings.atmosphericFog, true);
    syncEntities(rawDt, previewClock);
    gameScene.render();
    return;
  }

  const overlayBlocksInput = localPauseOpen || settingsOpen || codexOpen;
  if ((state.phase !== "playing" || overlayBlocksInput) && isPointerLocked()) {
    releaseTpsLock();
  }

  const localBefore = state.players[localPlayerId];
  let moveX = 0;
  let moveZ = 0;
  if (!overlayBlocksInput) {
    if (cameraMode === "tps") {
      const fx = Math.sin(tpsYaw);
      const fz = Math.cos(tpsYaw);
      const rx = -Math.cos(tpsYaw);
      const rz = Math.sin(tpsYaw);
      if (keys.has("KeyW") || keys.has("ArrowUp")) {
        moveX += fx;
        moveZ += fz;
      }
      if (keys.has("KeyS") || keys.has("ArrowDown")) {
        moveX -= fx;
        moveZ -= fz;
      }
      if (keys.has("KeyD") || keys.has("ArrowRight")) {
        moveX += rx;
        moveZ += rz;
      }
      if (keys.has("KeyA") || keys.has("ArrowLeft")) {
        moveX -= rx;
        moveZ -= rz;
      }
      if (localBefore) {
        const tpsAim = resolveTpsAim(localBefore.x, localBefore.z);
        lastAimX = tpsAim.x;
        lastAimZ = tpsAim.z;
        tpsTargetLocked = tpsAim.locked;
      }
    } else {
      tpsTargetLocked = false;
      const aim = gameScene.screenToAimPlane(mouseClientX, mouseClientY);
      if (aim) {
        lastAimX = aim.x;
        lastAimZ = aim.z;
      }
      if (keys.has("KeyW") || keys.has("ArrowUp")) {
        moveX -= 1;
        moveZ -= 1;
      }
      if (keys.has("KeyS") || keys.has("ArrowDown")) {
        moveX += 1;
        moveZ += 1;
      }
      if (keys.has("KeyD") || keys.has("ArrowRight")) {
        moveX += 1;
        moveZ -= 1;
      }
      if (keys.has("KeyA") || keys.has("ArrowLeft")) {
        moveX -= 1;
        moveZ += 1;
      }
    }
  }

  // Handle Solo level-up keyboard shortcut immediately
  if (sessionMode === "solo" && queuedCard !== undefined && state.phase === "levelup") {
    if (chooseUpgrade(state, localPlayerId, queuedCard)) {
      audio.play("powerup");
      if ((state.players[localPlayerId]?.pendingLevelUps.length ?? 0) === 0 && cameraMode === "tps") {
        requestTpsLock();
      }
    }
    queuedCard = undefined;
  }

  accumulator += rawDt;
  let steps = 0;
  while (accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
    accumulator -= FIXED_DT;
    steps += 1;
    inputSeq += 1;

    const input: PlayerInput = overlayBlocksInput
      ? {
          seq: inputSeq,
          moveX: 0,
          moveZ: 0,
          aimX: lastAimX,
          aimZ: lastAimZ,
          fire: false,
          megaphone: false,
          dash: false,
          interact: false,
        }
      : {
          seq: inputSeq,
          moveX,
          moveZ,
          aimX: lastAimX,
          aimZ: lastAimZ,
          fire: autoFire || mouseDownLeft,
          megaphone: queuedMegaphone,
          dash: queuedDash,
          interact: queuedInteract,
          pickCardIndex: queuedCard,
        };
    queuedMegaphone = false;
    queuedDash = false;
    queuedInteract = false;
    queuedCard = undefined;

    if (sessionMode === "solo") {
      const events = stepSimulation(state, { [localPlayerId]: input }, FIXED_DT);
      dispatchSimEvents(events, false);
    } else if (state.phase === "playing") {
      recordLocalInput(coopSync, input);
      stepCoopPrediction(state, coopSync, FIXED_DT, localPlayerId, input);
      ticksSinceInputSend += 1;
      if (shouldSendCoopInput(lastSentInput, input, ticksSinceInputSend)) {
        roomClient.send({ type: "input", input });
        lastSentInput = input;
        ticksSinceInputSend = 0;
      }
    }
  }

  if (sessionMode === "coop") {
    stepCoopInterpolation(state, coopSync, rawDt, localPlayerId);
  }

  const local = state.players[localPlayerId];
  if (local) {
    if (cameraMode === "tps") {
      gameScene.updateTpsCamera(local.x, local.z, tpsYaw, tpsPitch, rawDt);
      gameScene.setReticle(lastAimX, lastAimZ, false);
    } else {
      gameScene.updateGameCamera(local.x, local.z, lastAimX, lastAimZ, rawDt);
      gameScene.setReticle(lastAimX, lastAimZ, state.phase === "playing" && !overlayBlocksInput);
    }
    gameScene.updateOcclusionFade(local.x, local.z, chunkRenderer.getFadeables());
    gameScene.updateAtmosphere(
      sampleBiomeAtWorld(state.seed, local.x, local.z),
      state.stage,
      cameraMode,
      rawDt,
      settings.atmosphericFog,
      false,
    );
  }

  syncEntities(rawDt, state.elapsed);
  vfx.sync(state, rawDt, state.elapsed, (x, y, z) => gameScene.worldToScreen(x, y, z));
  hud.setCameraMode(cameraMode, isPointerLocked(), tpsTargetLocked);
  hud.setThreatBleed(computeThreatBleed(state.elapsed));
  hud.setAudioStatus(audio.getStatus());
  hud.update(state, localPlayerId, computeCompass(), computeInteractPrompt(), {
    mode: sessionMode,
    isHost: hostId === localPlayerId,
    localPauseOpen,
    downedAllies: computeDownedAllies(),
  });
  gameScene.render();
}

requestAnimationFrame(frame);
