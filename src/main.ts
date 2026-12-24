import "./fonts.css";
import "./style.css";
import { BALLOT_RADIUS, fileAt, signUpAt, signUpPrompt } from "./game/campaign";
import { ENEMY_ARCHETYPES } from "./game/director";
import { handKey } from "./game/items";
import { DEFAULT_SETTINGS, loadSettings, sanitizeSettings, saveSettings, type GameSettings } from "./game/settings";
import {
  advanceStage,
  aimSway,
  bribe,
  chestCostForPlayer,
  chooseUpgrade,
  createRunState,
  isTeleporterSealed,
  stepSimulation,
} from "./game/simulation";
import { describeBest, formatDailyResult, isDailySeed, recordDaily, type DailyResult } from "./game/daily";
import { newsOnAir } from "./game/news";
import type { CharacterId, EnemyKind, EnemyState, PlayerInput, PlayerState, PromiseId, RunState, SimEvent, SoundName } from "./game/types";
import { STATIONS, waterDepth } from "./game/city";
import { distanceToWall } from "./game/collision";
import { BAR_RADIUS } from "./game/court";
import { placePrompt } from "./game/places";
import { biomeAt, chunkKey, worldToChunk } from "./game/worldGen";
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
import { isUntouchable } from "./game/crowd";
import { DOSSIERS, dossierOf } from "./game/dossiers";
import { isBoss, Tension, type Scene } from "./render/music/music";
import { Soundscape } from "./render/soundscape";
import { createBearRig, disposeBearRig, updateBearRig, type BearRig } from "./render/bearModel";
import { BossGround } from "./render/bossGround";
import { createBossRig, disposeBossRig, updateBossRig, type BossRig } from "./render/bossModels";
import { createCharacterRig, disposeCharacterRig, updateCharacterRig, type CharacterRig } from "./render/characterModels";
import { buildAhead } from "./render/cityMap";
import { CityRenderer } from "./render/cityRenderer";
import { PlacesRenderer } from "./render/placesRenderer";
import { INK } from "./render/palette";
import { raisedBy, standOn } from "./render/terrain";
import { Horde } from "./render/horde";
import {
  HudController,
  type CompassInfo,
  type DownedIndicator,
  type ThreatBleed,
} from "./render/hud";
import { createBmwRig, updateBmwRig, type BmwRig } from "./render/bmwModel";
import { createClockRig, updateClockRig, type ClockRig } from "./render/clockModel";
import { createIliescuRig, disposeIliescuRig, updateIliescuRig, type IliescuRig } from "./render/iliescuModel";
import { createInfluencerRig, disposeInfluencerRig, updateInfluencerRig, type InfluencerRig } from "./render/influencerModel";
import { MenuUi, type MenuScreen } from "./render/menuUi";
import { Printer } from "./render/print";
import { GameScene, type CameraMode } from "./render/scene";
import { rememberColours, Topple, TOPPLE_SEC } from "./render/topple";
import { VfxRenderer } from "./render/vfx";
import { MANY, SAID, Words } from "./render/words";

const SOLO_PLAYER_ID = "p1";
const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;
const MAX_SUBSTEPS = 4;
/** From the last blow to the front page. */
const LAST_LOOK_SEC = 1.3;
/** When the photograph for it is taken: by then the candidate is on the ground, or has both arms up. */
const SHUTTER_SEC = 0.9;
/** The ballot that comes with a beaten Redactor-Șef lets him reach the ground first. */
const FALL_FIRST_SEC = 0.6;
/** Words are printed no further away than this. */
const WORD_RANGE = 26;
/** Where the camera from above looks. */
const ISO_YAW = (-3 * Math.PI) / 4;
const DUST = "#e8d3b0";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const hudRoot = document.getElementById("hud-root") as HTMLDivElement;

const gameScene = new GameScene(canvas);
const cityRenderer = new CityRenderer(gameScene.scene);
const placesRenderer = new PlacesRenderer(gameScene.scene);
const bossGround = new BossGround(gameScene.scene);
const vfx = new VfxRenderer(gameScene.scene, hudRoot);
const words = new Words(gameScene.scene, gameScene.renderer);
const audio = new SoundEngine();
const soundscape = new Soundscape(audio);
const tension = new Tension();

const playerRigs = new Map<string, CharacterRig>();
/** Enemies that are few and big; everyone else is drawn by the horde. */
type EnemyRig = BossRig | IliescuRig | BearRig | InfluencerRig | ClockRig | BmwRig;
const enemyRigs = new Map<number, EnemyRig>();
const horde = new Horde(gameScene.scene, puff, roomFrom, soundscape.say);
/** Bosses, bears and clocks on their way to the ground. */
const toppling: { rig: EnemyRig; topple: Topple }[] = [];
/** Seconds since the run or the stage ended. */
let sinceEnd = 0;
let photo: HTMLCanvasElement | null = null;
let cardsWait = 0;
/** The band has heard how it ended. */
let toldBand = false;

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
/** Result of the finished daily-seed run on screen; null while playing or on any other seed. */
let lastDaily: DailyResult | null = null;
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
let dustClock = 0;
let queuedInteract = false;
let builtSeed = NaN;
let builtBlocks = 0;
let lastPlace = { x: 0, z: 0 };
/** The map on TAB. Alone, time stands still while you read it. */
let mapOpen = false;
let queuedCard: 0 | 1 | 2 | undefined;
/** The hand they want exchanged for another (co-op). */
let queuedBribe: string | undefined;
let inputSeq = 0;

audio.setVolume(settings.masterVolume);
audio.setMuted(settings.muted);
audio.music.setVolume(settings.musicVolume);
gameScene.setScreenShakeEnabled(settings.screenShake);
gameScene.updateAtmosphere("plaza", 1, cameraMode, 0, settings.atmosphericFog);

function disposeEnemyRig(rig: EnemyRig): void {
  gameScene.scene.remove(rig.root);
  if (rig.kind === "iliescu") disposeIliescuRig(rig);
  else if (rig.kind === "bear") disposeBearRig(rig);
  else if (rig.kind === "mediaBoss" || rig.kind === "justiceBoss") disposeBossRig(rig);
  else if (rig.kind === "influencer" || rig.kind === "clone") disposeInfluencerRig(rig);
}

function clearEnemyRigs(): void {
  for (const rig of enemyRigs.values()) disposeEnemyRig(rig);
  enemyRigs.clear();
  for (const { rig } of toppling) disposeEnemyRig(rig);
  toppling.length = 0;
  horde.clear();
}

function clearRigs(): void {
  for (const rig of playerRigs.values()) {
    gameScene.scene.remove(rig.root);
    disposeCharacterRig(rig);
  }
  playerRigs.clear();
  clearEnemyRigs();
  vfx.clear();
  words.clear();
}

function clearTransientInputs(): void {
  keys.clear();
  mouseDownLeft = false;
  queuedMegaphone = false;
  queuedDash = false;
  queuedInteract = false;
  queuedCard = undefined;
  queuedBribe = undefined;
  mapOpen = false;
  hud.showMap(null);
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

/** Clears the last run away; the menus are drawn on paper, without a world behind them. */
function resetWorld(seedInput: string): void {
  currentSeed = seedInput.trim() || String(Math.floor(100000 + Math.random() * 899999));
  clearTransientInputs();
  releaseTpsLock();
  clearRigs();
  cityRenderer.reset();
  resetCoopSync(coopSync);
  lastSentInput = null;
  ticksSinceInputSend = 0;
  sessionMode = "solo";
  localPlayerId = SOLO_PLAYER_ID;
  hostId = SOLO_PLAYER_ID;
  localPauseOpen = false;
  applyRunDefaults();
  state = createRunState(
    currentSeed,
    [{ id: SOLO_PLAYER_ID, name: settings.playerName, characterId: selectedCharacter }],
    { pauseOnLevelUp: true },
  );
  menuUi.setSeed(currentSeed);
  hud.setMode("menu");
}

/** First words of every run: the city is big, and the map is one key away. */
const ARRIVED = "Bine ai venit la Gara de Nord! TAB îți arată harta.";

/** With `rehearsal`, only that kind of enemy comes, and the seed on the menu stays the way it was. */
function startSoloRun(seedInput: string, rehearsal?: EnemyKind): void {
  if (!rehearsal) currentSeed = seedInput.trim() || String(Math.floor(100000 + Math.random() * 899999));
  clearTransientInputs();
  clearRigs();
  cityRenderer.reset();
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
    rehearsal ? seedInput : currentSeed,
    [{ id: SOLO_PLAYER_ID, name: settings.playerName, characterId: selectedCharacter }],
    { pauseOnLevelUp: true, rehearsal },
  );
  menuUi.setSeed(currentSeed);
  menuUi.setScreen("game");
  menuUi.setSettingsOpen(false);
  menuUi.setCodexOpen(false);
  hud.setMode("game");
  hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
  if (cameraMode === "tps") requestTpsLock();
  syncEntities(0, 0);
  met.next = met.left = 0;
  met.queue = rehearsal ? [rehearsal] : [];
  if (!rehearsal) hud.pushToast(ARRIVED);
}

// ---------- Who is new on the street ----------

const MET_KEY = "ph_met_v1";
/** How long a card stays, and how long until the next one. */
const CARD_SEC = 7;
const CARD_GAP_SEC = 3;
const met = { known: loadMet(), queue: [] as EnemyKind[], next: 0, left: 0 };

function loadMet(): Set<EnemyKind> {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(MET_KEY) ?? "[]");
    return new Set(Array.isArray(raw) ? DOSSIERS.map((d) => d.kind).filter((k) => raw.includes(k)) : []);
  } catch {
    // Blocked or broken storage: everybody is new again
    return new Set();
  }
}

/** The first time somebody new comes close enough to be seen, a card says who they are and what to do about them. */
function introduce(dt: number, local: PlayerState | undefined): void {
  met.next -= dt;
  met.left -= dt;
  if (met.left <= 0) hud.introduce();
  if (!local || met.next > 0) return;
  const kind =
    met.queue.shift() ??
    (state.config.rehearsal
      ? undefined
      : state.enemies.find((e) => e.hp > 0 && !met.known.has(e.kind) && dossierOf(e.kind) && Math.hypot(e.x - local.x, e.z - local.z) < 15 && gameScene.sees(e.x, e.z))?.kind);
  const dossier = kind && dossierOf(kind);
  if (!kind || !dossier) return;
  met.next = CARD_SEC + CARD_GAP_SEC;
  met.left = state.config.rehearsal ? 2 * CARD_SEC : CARD_SEC;
  hud.introduce({ name: ENEMY_ARCHETYPES[kind].name, answer: dossier.answer, draw: (canvas) => printer.hunter(canvas, kind, 0.9) });
  if (state.config.rehearsal) return;
  met.known.add(kind);
  try {
    window.localStorage.setItem(MET_KEY, JSON.stringify([...met.known]));
  } catch {
    // Then the card comes again next time
  }
}

function navigate(next: "main" | "multi"): void {
  if (activeRoom && next === "main") {
    roomClient.send({ type: "leave_room" });
    activeRoom = null;
    menuUi.setLobby(null, null);
  }
  if (screen === "game") {
    resetWorld(currentSeed);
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
  audio.music.setVolume(settings.musicVolume);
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
    const biome = local ? biomeAt(local.x, local.z) : "plaza";
    gameScene.updateAtmosphere(biome, state.stage, cameraMode, 0, settings.atmosphericFog);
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
  resetWorld(currentSeed);
  screen = returnTo;
  menuUi.setScreen(returnTo);
  if (returnTo === "multi") {
    roomClient.connect();
    roomClient.send({ type: "list_rooms" });
  } else {
    roomClient.disconnect();
  }
}

function handleAdvanceStage(promise?: PromiseId): void {
  audio.unlock();
  if (sessionMode === "coop") {
    roomClient.send({ type: "host_action", action: "advance_stage", promise });
    return;
  }
  const events = advanceStage(state, promise);
  if (events.length === 0) return;
  clearTransientInputs();
  // Same city, same spot: only the paper changes
  clearEnemyRigs();
  vfx.clear();
  gameScene.setStageTheme(state.stage);
  hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
  for (const ev of events) {
    if (ev.kind === "toast") hud.pushToast(ev.message, ev.accent);
  }
  audio.play("score");
  syncEntities(0, state.elapsed);
}

function pickSoloCard(cardIndex: 0 | 1 | 2): boolean {
  const events: SimEvent[] = [];
  const picked = chooseUpgrade(state, localPlayerId, cardIndex, events);
  dispatchSimEvents(events, false);
  return picked;
}

function offerBribe(): void {
  if (sessionMode === "coop") {
    const hand = state.players[localPlayerId]?.pendingLevelUps[0];
    queuedBribe = hand && handKey(hand);
    return;
  }
  const events: SimEvent[] = [];
  bribe(state, localPlayerId, events);
  dispatchSimEvents(events, false);
}

function dispatchSimEvents(events: SimEvent[], isCoop: boolean): void {
  if (events.length === 0) return;
  vfx.consumeEvents(events);
  const local = state.players[localPlayerId];
  const down = { count: 0, x: 0, z: 0 };

  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.kind === "sfx") {
      if (ev.sound === "hurt") hearBlow(ev);
      else audio.play(ev.sound, ev);
      printWord(ev.sound, ev.x, ev.z);
    } else if (ev.kind === "shake") {
      gameScene.impact.shake(ev.intensity, local ? Math.hypot(ev.x - local.x, ev.z - local.z) : 0);
    } else if (ev.kind === "toast") {
      if (!ev.playerId || ev.playerId === localPlayerId) {
        hud.pushToast(ev.message, ev.accent);
      }
    } else if (ev.kind === "blind" && ev.playerId === localPlayerId) {
      hud.blind();
    } else if (ev.kind === "fell") {
      const at = bringDown(ev.id, ev.dx, ev.dz, ev.force, !isCoop);
      if (!at) continue;
      down.count += 1;
      down.x += at.x;
      down.z += at.z;
    }
  }
  if (down.count >= MANY) words.count(down.count, down.x / down.count, down.z / down.count, gameScene.camera);
}

/** Some sounds can also be read, if they happen where you can see them. */
function printWord(sound: SoundName, x?: number, z?: number): void {
  if (sound === "glass" && x !== undefined && z !== undefined) vfx.scatter("shard", x, z, 9, "#dbe6ff");
  const word = SAID[sound];
  const local = state.players[localPlayerId];
  if (!word || !local || x === undefined || z === undefined) return;
  if (Math.hypot(x - local.x, z - local.z) < WORD_RANGE && gameScene.sees(x, z)) words.say(word, x, z, gameScene.camera);
}

/** The co-op room is gone (expired or connection lost): back to the room list, with the reason shown. */
function dropToRoomList(message: string): void {
  const inCoopGame = screen === "game" && sessionMode === "coop";
  if (!inCoopGame && screen !== "lobby") return;
  activeRoom = null;
  menuUi.setLobby(null, null);
  if (inCoopGame) {
    settingsOpen = false;
    codexOpen = false;
    menuUi.setSettingsOpen(false);
    menuUi.setCodexOpen(false);
    resetWorld(currentSeed);
  }
  screen = "multi";
  menuUi.setScreen("multi");
  menuUi.setError(message);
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
        resetWorld(msg.room.seed);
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
      cityRenderer.reset();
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
      hud.pushToast(ARRIVED);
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
        gameScene.setStageTheme(state.stage);
        hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
        audio.play("score");
      }
      if (res.pendingDropped) audio.play("stamp");
      dispatchSimEvents(msg.events, true);
      return;
    }
    if (msg.type === "error") {
      if (msg.code === "ROOM_EXPIRED") {
        dropToRoomList(msg.message);
        roomClient.send({ type: "list_rooms" });
      } else if (screen === "game") {
        hud.pushToast(msg.message, "#ff6b6b");
      } else {
        menuUi.setError(msg.message);
      }
    }
  },
  onUnexpectedClose() {
    dropToRoomList("Conexiunea la server a fost pierdută.");
  },
});

const printer = new Printer(gameScene.renderer);

/** Copying can fail before it starts (old browser, page without https) or be refused later. */
async function copied(copy: () => Promise<void>): Promise<boolean> {
  try {
    await copy();
    return true;
  } catch {
    return false;
  }
}

const hud = new HudController(hudRoot, {
  onPickCard(cardIndex) {
    audio.unlock();
    if (sessionMode === "coop") {
      queuedCard = cardIndex;
      return;
    }
    if (pickSoloCard(cardIndex)) {
      if (state.phase === "playing" && cameraMode === "tps") requestTpsLock();
    }
  },
  onStamp() {
    audio.unlock();
    audio.play("stamp");
  },
  onBribe() {
    audio.unlock();
    offerBribe();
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
  async onCopyDaily() {
    if (!lastDaily) return false;
    return copied(() => navigator.clipboard.writeText(formatDailyResult(state.baseSeedLabel, lastDaily!)));
  },
  onMenu() {
    audio.unlock();
    closeCodex();
    closeSettings();
    if (sessionMode === "coop") {
      leaveCoopRoom("main");
      return;
    }
    resetWorld(currentSeed);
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
  onNewRun: startAnotherRun,
  async onCopyGazette(page) {
    const image = new Promise<Blob>((ok, fail) => page.toBlob((b) => (b ? ok(b) : fail(new Error("no image"))), "image/png"));
    return copied(() => navigator.clipboard.write([new ClipboardItem({ "image/png": image })]));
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
}, printer);

const menuUi = new MenuUi(hudRoot, currentSeed, settings, {
  onNavigate: navigate,
  onSelectCharacter(id) {
    selectedCharacter = id;
    if (screen === "lobby") {
      roomClient.send({ type: "set_character", characterId: id });
    }
  },
  onSeedChange(seedInput) {
    currentSeed = seedInput.trim() || currentSeed;
    menuUi.setSeed(currentSeed);
  },
  onPortrait: (canvas, id, time, slip) => printer.portrait(canvas, id, time, slip),
  onHunter: (canvas, kind, dt) => printer.hunter(canvas, kind, dt),
  onRehearse(kind) {
    audio.unlock();
    startSoloRun("proba", kind);
    audio.play("score");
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

function startAnotherRun(): void {
  audio.unlock();
  if (sessionMode === "coop") {
    roomClient.send({ type: "host_action", action: "new_run" });
    return;
  }
  startSoloRun(String(Math.floor(100000 + Math.random() * 899999)));
  audio.play("score");
}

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
  } else {
    cameraMode = "iso";
    releaseTpsLock();
  }
  hud.setCameraMode(cameraMode, isPointerLocked(), false);
}

function toggleAutoFire(): void {
  autoFire = !autoFire;
  hud.setAutoFire(autoFire);
  hud.pushToast(autoFire ? "Armele trag singure, spre cursor" : "Tragi tu, cu click stânga", "#ffd166");
}

function computeThreatBleed(elapsed: number): ThreatBleed {
  const local = state.players[localPlayerId];
  // From above you see them coming; only the camera behind you needs a warning
  if (cameraMode !== "tps" || !settings.threatBleed || !local || local.status !== "alive" || state.phase !== "playing") {
    return { bottom: 0, bottomLeft: 0, bottomRight: 0 };
  }
  const fx = Math.sin(tpsYaw);
  const fz = Math.cos(tpsYaw);
  const rx = -fz;
  const rz = fx;
  const maxDist = 11.5;

  let bottom = 0;
  let bottomLeft = 0;
  let bottomRight = 0;

  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    const harmless = e.kind === "clock" || e.territorialState === "idle" || (e.convincedTimer ?? 0) > 0;
    if (e.hp <= 0 || harmless) continue;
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

/** How far it is to the first house from (x, z), in the direction (nx, nz). */
function roomFrom(x: number, z: number, nx: number, nz: number): number {
  const { cx, cz } = worldToChunk(x, z);
  let room = Infinity;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const chunk = state.activeChunks[chunkKey(cx + dx, cz + dz)];
      if (chunk) room = Math.min(room, distanceToWall(x, z, nx, nz, chunk.colliders));
    }
  }
  return room;
}

/** Whoever took a blow groans, and you hear yours from the side it came from, and feel it. */
function hearBlow(at: { x?: number; z?: number }): void {
  const p = Object.values(state.players).find((q) => Math.hypot(q.x - (at.x ?? 0), q.z - (at.z ?? 0)) < 1.5);
  if (!p) return;
  const from = closestEnemy(p);
  const mine = p.id === localPlayerId;
  soundscape.hurt(p, mine, from);
  if (mine) gameScene.impact.blow(from ? p.x - from.x : 0, from ? p.z - from.z : 0, cameraMode === "tps" ? tpsYaw : ISO_YAW);
}

/** Somebody was beaten. The crowd is thrown over at once, the big ones take their time. Tells where it was. */
function bringDown(id: number, dx: number, dz: number, force: number, alone: boolean): { x: number; z: number } | null {
  // The simulation has already forgotten them; the screen remembers where they stood
  const rig = enemyRigs.get(id);
  const who = horde.who(id) ?? (rig && { kind: rig.kind, x: rig.root.position.x, z: rig.root.position.z });
  if (!who) return null;
  const { kind, x, z } = who;
  const local = state.players[localPlayerId];
  const near = Boolean(local && Math.hypot(x - local.x, z - local.z) < WORD_RANGE);
  // Somebody important: for a moment, the city is a page printed in two inks, with them in red
  const important = kind === "editor" || isBoss(kind);
  const red = near && important && gameScene.impact.print(alone);
  if (near && important) cardsWait = FALL_FIRST_SEC;
  if (kind === "editor" || kind === "anchor") vfx.scatter("sheet", x, z, kind === "editor" ? 11 : 2);
  if (horde.fell(id, dx, dz, force, red) || !rig) return { x, z };
  enemyRigs.delete(id);
  toppling.push({ rig, topple: new Topple(rig.root, rig.kind, dx, dz, { onLand: thud, onGone: puff }, red) });
  return { x, z };
}

function thud(x: number, z: number, scale: number, big: boolean): void {
  vfx.scatter("dust", x, z, big ? 14 : 5, DUST, scale, 0.3);
  audio.play(big ? "slam" : "land", { x, z });
  if (!big) return;
  vfx.consumeEvents([{ kind: "shockwave", x, z, radius: 3 * scale, color: INK.navy }]);
  const local = state.players[localPlayerId];
  gameScene.impact.shake(0.7, local ? Math.hypot(x - local.x, z - local.z) : 0);
  words.say("BUF!", x, z, gameScene.camera);
}

/** Where a body vanishes. */
function puff(x: number, z: number, scale: number): void {
  vfx.scatter("dust", x, z, 3, "#ffffff", 0.9 * scale, 0.4);
}

/** The photographer looks for a place with no house in the way, as close as possible to the view you have. */
function photographEnd(p: { x: number; z: number; yaw: number }): HTMLCanvasElement | null {
  const sitter = playerRigs.get(localPlayerId)?.root;
  if (!sitter) return null;
  const lying = state.phase === "defeat";
  const facing = lying ? (cameraMode === "tps" ? tpsYaw + Math.PI : Math.PI / 4) : p.yaw;
  const far = lying ? 4.6 : 6.2;
  let best = { yaw: facing, room: 0, cost: Infinity };
  for (const turn of [0.35, -0.35, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9, 2.6, -2.6]) {
    const yaw = facing + turn;
    const room = roomFrom(p.x, p.z, Math.sin(yaw), Math.cos(yaw)) - 0.6;
    const cost = Math.max(0, far - room) + 0.3 * Math.abs(turn);
    if (cost < best.cost) best = { yaw, room, cost };
  }
  const shot = { x: p.x, z: p.z, yaw: best.yaw, far: Math.max(2.6, Math.min(far, best.room)), lying };
  return gameScene.photograph(shot, sitter, (sees) => horde.sync(state, 0, sees));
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
    if (e.hp <= 0 || e.territorialState === "idle" || (e.convincedTimer ?? 0) > 0 || isUntouchable(e)) continue;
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

/** Whoever is close enough to have dealt the blow. */
function closestEnemy(p: { x: number; z: number }): { x: number; z: number } | null {
  let best: EnemyState | null = null;
  let distance = 6;
  for (const e of state.enemies) {
    const d = Math.hypot(e.x - p.x, e.z - p.z) - e.radius;
    if (e.hp <= 0 || d >= distance) continue;
    distance = d;
    best = e;
  }
  return best;
}

/** Whoever walks into Dâmbovița goes in up to the waist. */
function wade(root: { position: { y: number } } | undefined, at: { x: number; z: number }): void {
  if (root) root.position.y -= waterDepth(at.x, at.z);
}

function syncEntities(dt: number, elapsed: number): void {
  cityRenderer.sync(state, elapsed, state.players[localPlayerId] ?? { x: 0, z: 0 });
  placesRenderer.sync(state, localPlayerId, elapsed);
  bossGround.sync(state, dt);

  const livePlayers = new Set(state.playerOrder);
  dustClock += dt;
  const kickDust = dustClock > 0.13;
  if (kickDust) dustClock = 0;
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) continue;
    if (kickDust && state.phase === "playing" && p.status === "alive" && aimSway(p) > 0.9) {
      vfx.scatter("dust", p.x, p.z, 2, DUST, 0.6, 0.12);
    }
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
    const { motion } = rig;
    const feet = Math.floor(motion.stride / Math.PI);
    const stood = motion.fallT < 0;
    updateCharacterRig(rig, p, dt, { threat: closestEnemy(p), won: state.phase === "victory", lost: state.phase === "defeat" });
    if (Math.floor(motion.stride / Math.PI) !== feet) soundscape.step(p, pid === localPlayerId);
    if (stood && motion.fallT >= 0) soundscape.soon(0.27, "land", p);
  }
  for (const [pid, rig] of playerRigs) {
    if (!livePlayers.has(pid)) {
      gameScene.scene.remove(rig.root);
      disposeCharacterRig(rig);
      playerRigs.delete(pid);
    }
  }

  gameScene.takeAim();
  horde.sync(state, dt, gameScene.sees, cameraMode === "tps" ? tpsYaw + Math.PI : Math.PI / 4);
  const liveEnemies = new Set<number>();
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i]!;
    if (e.hp <= 0 || horde.draws(e.kind)) continue;
    liveEnemies.add(e.id);
    let rig = enemyRigs.get(e.id);
    if (rig && rig.kind !== e.kind) {
      disposeEnemyRig(rig);
      rig = undefined;
    }
    if (!rig) {
      if (e.kind === "iliescu") rig = createIliescuRig();
      else if (e.kind === "bear") rig = createBearRig();
      else if (e.kind === "mediaBoss" || e.kind === "justiceBoss") rig = createBossRig(e.kind);
      else if (e.kind === "smecher") rig = createBmwRig();
      else if (e.kind === "influencer" || e.kind === "clone") rig = createInfluencerRig(e.kind, e.id);
      else rig = createClockRig();
      rememberColours(rig.root);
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
      case "mediaBoss":
      case "justiceBoss":
        updateBossRig(rig, e, elapsed);
        break;
      case "influencer":
      case "clone":
        updateInfluencerRig(rig, e, elapsed);
        break;
      case "clock":
        updateClockRig(rig, e, elapsed);
        break;
      case "smecher":
        updateBmwRig(rig, e, elapsed);
        break;
    }
  }
  for (const e of state.enemies) wade(enemyRigs.get(e.id)?.root, e);
  for (const id of state.playerOrder) if (state.players[id]) wade(playerRigs.get(id)?.root, state.players[id]!);
  for (let i = toppling.length - 1; i >= 0; i--) {
    const { rig, topple } = toppling[i]!;
    if (topple.step(dt)) continue;
    disposeEnemyRig(rig);
    toppling.splice(i, 1);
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
  const scr = gameScene.worldToScreen(x, y + raisedBy(x, z), z);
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

/** Up to three arrows: the open districts while the team has to choose, then whatever it has to do next. */
function computeCompasses(): CompassInfo[] {
  const local = state.players[localPlayerId];
  const tp = state.teleporter;
  if (!local || state.phase === "victory" || state.config.rehearsal) return [];
  const near = (spots: readonly { x: number; z: number }[]) =>
    spots.reduce<{ x: number; z: number } | null>((best, s) => (!best || Math.hypot(s.x - local.x, s.z - local.z) < Math.hypot(best.x - local.x, best.z - local.z) ? s : best), null);

  const order = tp.activated ? state.enemies.find((e) => e.id === tp.bossId)?.court?.rule : null;
  let targets: { x: number; z: number; label: string; arrived: number }[] = [];
  if (!tp.chosen) {
    targets = state.open.map((id) => ({ ...STATIONS[id], label: STATIONS[id].short, arrived: BALLOT_RADIUS }));
  } else if (tp.clockTimer > 0) {
    const clock = near(state.enemies.filter((e) => e.kind === "clock" && e.hp > 0));
    if (clock) targets = [{ x: clock.x, z: clock.z, label: "Sparge ceasul", arrived: 3 }];
  } else if (order?.kind === "bar") {
    targets = [{ x: order.x, z: order.z, label: "La bară!", arrived: BAR_RADIUS }];
  } else if (!tp.activated && isTeleporterSealed(tp)) {
    const goal =
      tp.objective === "conference"
        ? { at: { x: tp.objX, z: tp.objZ }, label: "Conferință" }
        : tp.objective === "files"
          ? { at: near(tp.files), label: "Dosar" }
          : tp.objective === "thieves"
            ? { at: near(state.enemies.filter((e) => e.flee && e.hp > 0)), label: "Hoț" }
            : tp.objective === "editors"
              ? { at: near(state.enemies.filter((e) => e.kind === "editor" && e.hp > 0)), label: "Redactor-Șef" }
              : null;
    if (goal?.at) targets = [{ x: goal.at.x, z: goal.at.z, label: goal.label, arrived: 4 }];
  } else {
    targets = [{ x: tp.x, z: tp.z, label: "Secția de votare", arrived: tp.activated ? tp.chargeRadius : 6 }];
  }

  const arrows: CompassInfo[] = [];
  for (const t of targets) {
    const distanceMeters = Math.hypot(t.x - local.x, t.z - local.z);
    const proj = projectToScreenEdge(t.x, 2.0, t.z, 95, 150, 150);
    if (proj.onScreen || distanceMeters < t.arrived) continue;
    // Keep clear of the clock, level and gold panels in the top-left corner
    if (proj.screenX < 380) proj.screenY = Math.max(190, proj.screenY);
    // Two places in the same direction would print over each other
    for (const a of arrows) if (Math.abs(a.screenX - proj.screenX) < 220 && Math.abs(a.screenY - proj.screenY) < 40) proj.screenY = a.screenY + (proj.screenY < window.innerHeight / 2 ? 44 : -44);
    arrows.push({ screenX: proj.screenX, screenY: proj.screenY, angleRad: proj.angleRad, distanceMeters, label: t.label });
  }
  return arrows;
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
  if (!local || local.status !== "alive" || state.config.rehearsal) return null;

  const signing = signUpAt(state, local.x, local.z);
  if (signing) return signUpPrompt(signing);
  if (state.teleporter.chosen && !state.teleporter.activated && Math.hypot(local.x - state.teleporter.x, local.z - state.teleporter.z) <= BALLOT_RADIUS) {
    if (isTeleporterSealed(state.teleporter)) return "Secția e încă închisă: termină întâi ce scrie sus";
    const bossName = ENEMY_ARCHETYPES[state.teleporter.bossKind].name;
    return `[F] Deschide urnele (vine ${bossName})`;
  }

  const file = fileAt(state, local.x, local.z);
  if (file) return `Xeroxezi dosarul: încă ${Math.ceil(file.left)} s`;

  const place = placePrompt(state, local, chestCostForPlayer(local, state.promises));
  if (place) return place;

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
    const cost = chestCostForPlayer(local, state.promises);
    return local.gold >= cost
      ? `[F] Deschide cufărul: ${cost} aur, alegi unul din trei`
      : `Cufărul costă ${cost} aur: îți mai trebuie ${cost - local.gold}`;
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
    e.preventDefault(); // in locked full screen this keeps a short press from leaving it
    if (e.repeat) return;
    if (codexOpen) {
      closeCodex();
      return;
    }
    if (settingsOpen) {
      closeSettings();
      return;
    }
    if (mapOpen) {
      mapOpen = false;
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
    if (!settingsOpen && !codexOpen && (screen === "main" || screen === "lobby")) {
      if (e.code === "ArrowLeft" && !e.repeat) {
        e.preventDefault();
        menuUi.cycleCharacter(-1);
      } else if (e.code === "ArrowRight" && !e.repeat) {
        e.preventDefault();
        menuUi.cycleCharacter(1);
      } else if (e.code === "Enter" && !e.repeat && screen === "main" && target === document.body) {
        startSoloRun(currentSeed);
        audio.play("score");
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
  if (e.code === "Tab") {
    e.preventDefault();
    if (!e.repeat && (mapOpen || (state.phase === "playing" && !localPauseOpen && !settingsOpen && !codexOpen))) {
      mapOpen = !mapOpen;
      // Back to looking around with the mouse, without an extra click
      if (!mapOpen && cameraMode === "tps") requestTpsLock();
    }
    return;
  }

  const canPickCard =
    sessionMode === "solo"
      ? state.phase === "levelup"
      : state.phase === "playing" && !localPauseOpen && !settingsOpen && !codexOpen;
  if (canPickCard) {
    const count = state.players[localPlayerId]?.pendingLevelUps[0]?.length ?? 0;
    if (count > 0) {
      const card = (["Digit1", "Digit2", "Digit3"] as const).indexOf(e.code as "Digit1");
      if (card >= 0 && card < count) {
        if (sessionMode === "solo") hud.voteUpgrade(card as 0 | 1 | 2);
        else queuedCard = card as 0 | 1 | 2;
        return;
      }
      if (e.code === "Digit4" && !e.repeat) {
        hud.offerBribe();
        return;
      }
    }
  }

  if (localPauseOpen || settingsOpen || codexOpen) return;

  // Dying is part of the game, so getting back in takes one key
  if (e.code === "KeyR" && !e.repeat && (state.phase === "victory" || state.phase === "defeat") && hostId === localPlayerId) {
    startAnotherRun();
    return;
  }

  if (e.code === "Space") {
    // Also keeps Space from pressing the last clicked button
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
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

resetWorld(currentSeed);
menuUi.setScreen("main");
menuUi.setSelectedCharacter(selectedCharacter);

// Long before the first click
void audio.prepare();
window.setTimeout(() => printer.warmUp(), 1200);

let lastTime = performance.now();
let accumulator = 0;
let lastAimX = 0;
let lastAimZ = 6;

/** On the end screen of a daily-seed run: save it if it is today's best, and show how it compares. */
function updateDailyResult(): void {
  const over = state.phase === "victory" || state.phase === "defeat";
  const local = state.players[localPlayerId];
  if (!over || !local || !isDailySeed(state.baseSeedLabel)) {
    if (lastDaily || !over) hud.setDailyResult(null);
    lastDaily = null;
    return;
  }
  if (lastDaily) return;
  lastDaily = {
    characterId: local.characterId,
    platform: local.platform,
    won: state.phase === "victory",
    stage: state.stage,
    seconds: state.elapsed,
    level: state.teamLevel,
    kills: state.totalKills,
  };
  let store: Storage | null = null;
  try {
    store = window.localStorage;
  } catch {
    // Blocked storage (some embedded pages): show this run without a saved record
  }
  const { best, isRecord } = recordDaily(state.baseSeedLabel, lastDaily, store);
  hud.setDailyResult(`📅 Seed-ul zilei · ${isRecord ? "record nou" : "recordul tău"}: ${describeBest(best)}`);
}

/** What the band has to go by. */
function musicScene(over: boolean, stopped: boolean, dt: number): Scene {
  if (over) {
    tension.reset();
    return { at: "page" };
  }
  const paused = state.phase === "paused" || localPauseOpen || settingsOpen || codexOpen;
  const mood = tension.update(state, soundscape.crowd, soundscape.wasStruck(), stopped ? 0 : dt);
  return { at: "run", stage: state.stage, mood, hush: paused ? "paused" : stopped ? "choosing" : "no" };
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  menuUi.tickCodex(rawDt);
  if (screen !== "game") {
    menuUi.tick(rawDt);
    soundscape.update(state, undefined, { mode: cameraMode, yaw: tpsYaw }, rawDt, false);
    audio.music.update(screen === "lobby" ? { at: "lobby", friends: activeRoom?.members.length ?? 1 } : { at: "menu" }, rawDt);
    return;
  }

  if (state.phase !== "playing") mapOpen = false;
  hud.showMap(mapOpen ? state : null, localPlayerId);
  const overlayBlocksInput = localPauseOpen || settingsOpen || codexOpen || mapOpen;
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

  const sprinting = (keys.has("ShiftLeft") || keys.has("ShiftRight")) && (moveX !== 0 || moveZ !== 0);

  gameScene.impact.update(rawDt);
  // Alone, time stops for a blink when somebody important goes down
  const holding = sessionMode === "solo" && gameScene.impact.holding;
  if (!holding && !(mapOpen && sessionMode === "solo")) accumulator += rawDt;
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
          sprint: sprinting,
          interact: queuedInteract,
          pickCardIndex: queuedCard,
          pickCardKind: queuedCard === undefined ? undefined : state.players[localPlayerId]?.pendingLevelUps[0]?.[0]?.kind,
          bribeFor: queuedBribe,
        };
    queuedMegaphone = false;
    queuedDash = false;
    queuedInteract = false;
    queuedCard = undefined;
    queuedBribe = undefined;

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

  if (builtSeed !== state.seed) {
    builtSeed = state.seed;
    builtBlocks = 0;
  }
  buildAhead(state.seed, Math.max(1, state.worldPlayerCount), builtBlocks++);

  const local = state.players[localPlayerId];
  if (local) {
    // Off the metro: the camera does not fly across the city after you
    if (Math.hypot(local.x - lastPlace.x, local.z - lastPlace.z) > 20) gameScene.resetCamera(local.x, local.z);
    lastPlace = { x: local.x, z: local.z };
    standOn(local.x, local.z, cameraMode === "iso", rawDt);
    const sway = aimSway(local);
    hud.setAimSway(sway);
    if (cameraMode === "tps") {
      gameScene.updateTpsCamera(local.x, local.z, tpsYaw, tpsPitch, rawDt, sway, roomFrom(local.x, local.z, -Math.sin(tpsYaw), -Math.cos(tpsYaw)), state.phase === "defeat");
      gameScene.setReticle(lastAimX, lastAimZ, false);
    } else {
      gameScene.updateGameCamera(local.x, local.z, lastAimX, lastAimZ, rawDt);
      gameScene.setReticle(lastAimX, lastAimZ, state.phase === "playing" && !overlayBlocksInput, sway);
    }
    gameScene.setBlackout(newsOnAir(state.news, "pana") && state.phase === "playing");
    gameScene.updateAtmosphere(
      biomeAt(local.x, local.z),
      state.stage,
      cameraMode,
      rawDt,
      settings.atmosphericFog,
    );
  }

  // With the game stopped for a card, a pause or the map, everybody holds their pose
  cardsWait -= rawDt;
  const stopped = sessionMode === "solo" && ((state.phase === "levelup" && cardsWait <= 0) || state.phase === "paused" || mapOpen);
  syncEntities(stopped || holding ? 0 : rawDt, state.elapsed);
  // Nobody wants a page over the best part: it waits until the candidate, or the boss, is on the ground
  const over = state.phase === "defeat" || state.phase === "victory" || state.phase === "stageclear";
  sinceEnd = over ? sinceEnd + rawDt : 0;
  soundscape.update(state, local, { mode: cameraMode, yaw: tpsYaw }, rawDt, state.phase === "playing" && !stopped);
  if (over && !toldBand) audio.music.finish(state.phase !== "defeat");
  toldBand = over;
  audio.music.update(musicScene(over, stopped, rawDt), rawDt);
  const curtain = !over || (state.phase === "defeat" ? sinceEnd > LAST_LOOK_SEC : sinceEnd > (state.phase === "victory" ? LAST_LOOK_SEC : 0) && (toppling.length === 0 || sinceEnd > TOPPLE_SEC));
  const onScreen = (x: number, y: number, z: number) => gameScene.worldToScreen(x, y + raisedBy(x, z), z);
  vfx.sync(state, holding ? 0 : rawDt, state.elapsed, onScreen);
  vfx.showPrices(state, local, onScreen);
  words.update(rawDt);
  introduce(stopped ? 0 : rawDt, state.phase === "playing" ? local : undefined);
  if (!over) photo = null;
  else if (!photo && local && state.phase !== "stageclear" && sinceEnd > SHUTTER_SEC) photo = photographEnd(local);
  hud.setCameraMode(cameraMode, isPointerLocked(), tpsTargetLocked);
  hud.setThreatBleed(computeThreatBleed(state.elapsed));
  hud.setAudioStatus(audio.getStatus());
  hud.update(state, localPlayerId, computeCompasses(), computeInteractPrompt(), {
    mode: sessionMode,
    isHost: hostId === localPlayerId,
    localPauseOpen,
    curtain,
    cards: cardsWait <= 0,
    photo,
    downedAllies: computeDownedAllies(),
  });
  updateDailyResult();
  cityRenderer.syncHorizon(gameScene.camera.position, gameScene.horizon, settings.atmosphericFog);
  gameScene.render(local?.x, local?.z);
}

requestAnimationFrame(frame);
