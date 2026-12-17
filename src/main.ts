import "./style.css";
import { CHARACTERS } from "./game/characters";
import { ENEMY_ARCHETYPES, getStageConfig } from "./game/director";
import {
  advanceStage,
  chestCostForPlayer,
  chooseUpgrade,
  createRunState,
  stepSimulation,
} from "./game/simulation";
import type { CharacterId, PlayerInput, RunState } from "./game/types";
import { SoundEngine } from "./render/audio";
import { createCharacterRig, disposeCharacterRig, updateCharacterRig, type CharacterRig } from "./render/characterModels";
import { ChunkRenderer } from "./render/chunkRenderer";
import { createDragonRig, updateDragonRig, type DragonRig } from "./render/dragonModel";
import { HudController, type CompassInfo, type ThreatBleed } from "./render/hud";
import { createIliescuRig, disposeIliescuRig, updateIliescuRig, type IliescuRig } from "./render/iliescuModel";
import { GameScene, type CameraMode } from "./render/scene";
import { VfxRenderer } from "./render/vfx";

const LOCAL_PLAYER_ID = "p1";
const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;
const MAX_SUBSTEPS = 4;

const canvas = document.getElementById("game") as HTMLCanvasElement;
const hudRoot = document.getElementById("hud-root") as HTMLDivElement;

const gameScene = new GameScene(canvas);
const chunkRenderer = new ChunkRenderer(gameScene.scene);
const vfx = new VfxRenderer(gameScene.scene, hudRoot);
const audio = new SoundEngine();

const playerRigs = new Map<string, CharacterRig>();
type EnemyRig = DragonRig | IliescuRig;
const enemyRigs = new Map<number, EnemyRig>();

let appMode: "title" | "game" = "title";
let selectedCharacter: CharacterId = "sosoaca";
let currentSeed = String(Math.floor(100000 + Math.random() * 899999));
let state: RunState = createRunState(currentSeed, [
  { id: LOCAL_PLAYER_ID, name: CHARACTERS[selectedCharacter].name, characterId: selectedCharacter },
]);

const keys = new Set<string>();
let cameraMode: CameraMode = "iso";
let tpsYaw = 0;
let tpsPitch = 0.56;
let tpsTargetLocked = false;
let intentionalUnlock = false;
let lastAutoPauseAt = 0;
let autoFire = true;
let mouseDownLeft = false;
let mouseClientX = window.innerWidth * 0.5;
let mouseClientY = window.innerHeight * 0.5;
let queuedMegaphone = false;
let queuedDash = false;
let queuedCard: 0 | 1 | 2 | undefined;
let inputSeq = 0;

function isIliescuRig(rig: EnemyRig): rig is IliescuRig {
  return "halo" in rig;
}

function disposeEnemyRig(rig: EnemyRig): void {
  gameScene.scene.remove(rig.root);
  if (isIliescuRig(rig)) disposeIliescuRig(rig);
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

function resetWorld(seedInput: string, mode: "title" | "game"): void {
  currentSeed = seedInput.trim() || String(Math.floor(100000 + Math.random() * 899999));
  keys.clear();
  mouseDownLeft = false;
  queuedMegaphone = false;
  queuedDash = false;
  queuedCard = undefined;
  if (mode === "title") releaseTpsLock();
  clearRigs();
  chunkRenderer.reset();
  gameScene.setStageTheme(1);
  gameScene.resetCamera(0, 0);
  state = createRunState(
    currentSeed,
    [{ id: LOCAL_PLAYER_ID, name: CHARACTERS[selectedCharacter].name, characterId: selectedCharacter }],
    { pauseOnLevelUp: true },
  );
  appMode = mode;
  hud.setSeed(currentSeed);
  hud.setMode(mode);
  hud.setThreatBleed({ bottom: 0, bottomLeft: 0, bottomRight: 0 });
  if (mode === "game" && cameraMode === "tps") requestTpsLock();
  syncEntities(0, 0);
}

function handleAdvanceStage(): void {
  audio.unlock();
  const events = advanceStage(state);
  if (events.length === 0) return;
  keys.clear();
  mouseDownLeft = false;
  queuedMegaphone = false;
  queuedDash = false;
  queuedCard = undefined;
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

const hud = new HudController(hudRoot, currentSeed, {
  onStart(seedInput) {
    audio.unlock();
    resetWorld(seedInput, "game");
    audio.play("score");
  },
  onSelectCharacter(id) {
    selectedCharacter = id;
    if (appMode === "title") {
      resetWorld(currentSeed, "title");
      hud.setSelectedCharacter(id);
    }
  },
  onSeedPreviewChange(seedInput) {
    if (appMode === "title") {
      resetWorld(seedInput, "title");
    }
  },
  onPickCard(cardIndex) {
    audio.unlock();
    if (chooseUpgrade(state, LOCAL_PLAYER_ID, cardIndex)) {
      audio.play("powerup");
      if (state.phase === "playing" && cameraMode === "tps") requestTpsLock();
    }
  },
  onResume() {
    audio.unlock();
    if (state.phase === "paused") {
      state.phase = "playing";
      if (cameraMode === "tps") requestTpsLock();
    }
  },
  onAdvanceStage() {
    handleAdvanceStage();
  },
  onMenu() {
    audio.unlock();
    resetWorld(currentSeed, "title");
    hud.setSelectedCharacter(selectedCharacter);
  },
  onRestartSameSeed() {
    audio.unlock();
    resetWorld(currentSeed, "game");
    audio.play("score");
  },
  onNewRun() {
    audio.unlock();
    const freshSeed = String(Math.floor(100000 + Math.random() * 899999));
    resetWorld(freshSeed, "game");
    audio.play("score");
  },
  onToggleMute() {
    audio.unlock();
    hud.setMuted(audio.toggleMute());
  },
  onToggleAutoFire() {
    audio.unlock();
    toggleAutoFire();
  },
  onToggleCamera() {
    audio.unlock();
    toggleCameraMode();
  },
  onTogglePause() {
    togglePause();
  },
});

function togglePause(): void {
  if (appMode !== "game") return;
  if (state.phase === "playing") {
    state.phase = "paused";
    releaseTpsLock();
  } else if (state.phase === "paused") {
    state.phase = "playing";
    if (cameraMode === "tps") requestTpsLock();
  }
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

function toggleCameraMode(): void {
  if (cameraMode === "iso") {
    cameraMode = "tps";
    const local = state.players[LOCAL_PLAYER_ID];
    tpsYaw = local ? local.yaw : 0;
    tpsPitch = 0.56;
    if (appMode === "game" && state.phase === "playing") {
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

/** Computes red edge-bleed intensity (bottom, bottom-left, bottom-right) for close enemies behind/flanking the camera. */
function computeThreatBleed(elapsed: number): ThreatBleed {
  const local = state.players[LOCAL_PLAYER_ID];
  if (!local || local.status !== "alive" || state.phase !== "playing") {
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
    if (e.hp <= 0) continue;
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
    if (dotFwd < -0.18 && Math.abs(dotRight) < 0.78) {
      bottom = Math.max(bottom, prox);
    }
    if (dotRight <= -0.15) {
      bottomLeft = Math.max(bottomLeft, prox * Math.min(1, -dotRight + 0.35));
    }
    if (dotRight >= 0.15) {
      bottomRight = Math.max(bottomRight, prox * Math.min(1, dotRight + 0.35));
    }
  }

  const pulse = 0.84 + Math.sin(elapsed * 10) * 0.16;
  return {
    bottom: Math.min(1, bottom * pulse),
    bottomLeft: Math.min(1, bottomLeft * pulse),
    bottomRight: Math.min(1, bottomRight * pulse),
  };
}

/** Soft aim-assist lock-in for 3rd-Person mode: snaps aim to an enemy near the center crosshair ray. */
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
    if (e.hp <= 0) continue;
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

function toggleAutoFire(): void {
  autoFire = !autoFire;
  hud.setAutoFire(autoFire);
  hud.pushToast(autoFire ? "Auto-Foc: PORNIT (trage spre cursor)" : "Auto-Foc: OPRIT (Click stânga pentru foc)", "#ffd166");
}

function syncEntities(dt: number, elapsed: number): void {
  chunkRenderer.sync(state.activeChunks, state.openedChestIds, state.teleporter, elapsed);

  // Sync all players (multi-player ready from Stage 1!)
  const livePlayers = new Set(state.playerOrder);
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (!p) continue;
    let rig = playerRigs.get(pid);
    if (rig && rig.characterId !== p.characterId) {
      gameScene.scene.remove(rig.root);
      disposeCharacterRig(rig);
      rig = undefined;
    }
    if (!rig) {
      rig = createCharacterRig(p.characterId, p.accentColor);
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

  // Sync all active enemies (dragons + Stage 3 Ion Iliescu boss)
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
      rig = e.kind === "iliescu" ? createIliescuRig() : createDragonRig(e.kind);
      gameScene.scene.add(rig.root);
      enemyRigs.set(e.id, rig);
    }
    if (isIliescuRig(rig)) updateIliescuRig(rig, e, elapsed);
    else updateDragonRig(rig, e, elapsed);
  }
  for (const [eid, rig] of enemyRigs) {
    if (!liveEnemies.has(eid)) {
      disposeEnemyRig(rig);
      enemyRigs.delete(eid);
    }
  }
}

function computeCompass(): CompassInfo {
  const local = state.players[LOCAL_PLAYER_ID];
  const tp = state.teleporter;
  if (!local || state.phase === "victory") {
    return { visible: false, screenX: 0, screenY: 0, angleRad: 0, distanceMeters: 0, activated: tp.activated };
  }
  const dist = Math.hypot(tp.x - local.x, tp.z - local.z);
  const scr = gameScene.worldToScreen(tp.x, 2.0, tp.z);
  const w = window.innerWidth;
  const h = window.innerHeight;
  const padX = 95;
  const padTop = 85;
  const padBottom = 150;

  if (scr.inFront && scr.x >= padX && scr.x <= w - padX && scr.y >= padTop && scr.y <= h - padBottom) {
    return { visible: false, screenX: scr.x, screenY: scr.y, angleRad: 0, distanceMeters: dist, activated: tp.activated };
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
    visible: true,
    screenX: Math.max(padX, Math.min(w - padX, cx + ux * t)),
    screenY: Math.max(padTop, Math.min(h - padBottom, cy + uy * t)),
    angleRad: Math.atan2(uy, ux),
    distanceMeters: dist,
    activated: tp.activated,
  };
}

function computeInteractPrompt(): string | null {
  const local = state.players[LOCAL_PLAYER_ID];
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
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

  audio.unlock();
  keys.add(e.code);

  if (e.code === "KeyM") {
    if (!e.repeat) hud.setMuted(audio.toggleMute());
    return;
  }

  if (appMode !== "game") return;

  if (e.code === "KeyQ") {
    if (!e.repeat) toggleAutoFire();
    return;
  }

  if (e.code === "KeyV") {
    if (!e.repeat) toggleCameraMode();
    return;
  }

  if (e.code === "Escape") {
    if (!e.repeat && performance.now() - lastAutoPauseAt > 200) {
      togglePause();
    }
    return;
  }

  if (state.phase === "levelup") {
    const count = state.players[LOCAL_PLAYER_ID]?.pendingLevelUps[0]?.length ?? 0;
    if (e.code === "Digit1" && count >= 1) queuedCard = 0;
    else if (e.code === "Digit2" && count >= 2) queuedCard = 1;
    else if (e.code === "Digit3" && count >= 3) queuedCard = 2;
    return;
  }

  if (e.code === "Space" || e.code === "ShiftLeft" || e.code === "ShiftRight") {
    e.preventDefault();
    queuedDash = true;
  }
  if (e.code === "KeyE") {
    queuedMegaphone = true;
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
  if (cameraMode === "tps" && isPointerLocked() && appMode === "game" && state.phase === "playing") {
    tpsYaw -= e.movementX * 0.0026;
    tpsPitch = Math.max(0.24, Math.min(0.92, tpsPitch + e.movementY * 0.002));
    return;
  }
  mouseClientX = e.clientX;
  mouseClientY = e.clientY;
});

// In 3rd-Person pointer-lock mode, browsers consume Esc to unlock without firing keydown Escape.
// Pause immediately whenever pointer lock is dropped by the user during active gameplay.
document.addEventListener("pointerlockchange", () => {
  if (isPointerLocked()) {
    intentionalUnlock = false;
    return;
  }
  if (intentionalUnlock) {
    intentionalUnlock = false;
    return;
  }
  if (cameraMode === "tps" && appMode === "game" && state.phase === "playing") {
    state.phase = "paused";
    lastAutoPauseAt = performance.now();
  }
});

canvas.addEventListener("mousedown", (e) => {
  audio.unlock();
  mouseClientX = e.clientX;
  mouseClientY = e.clientY;
  if (appMode !== "game" || state.phase !== "playing") return;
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

// Initial world setup for Title screen preview
resetWorld(currentSeed, "title");

// Fixed-timestep main loop (clamped dt <= 0.05s prevents tab-switch teleport spikes)
let lastTime = performance.now();
let accumulator = 0;
let previewClock = 0;
let lastAimX = 0;
let lastAimZ = 6;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (appMode === "title") {
    previewClock += rawDt;
    gameScene.updateTitleCamera(previewClock);
    syncEntities(rawDt, previewClock);
    gameScene.render();
    return;
  }

  const local = state.players[LOCAL_PLAYER_ID];

  // Free pointer lock automatically whenever a modal (level-up, pause, victory, defeat) opens
  if (state.phase !== "playing" && isPointerLocked()) {
    releaseTpsLock();
  }

  // Movement & aiming depend cleanly on active camera mode
  let moveX = 0;
  let moveZ = 0;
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
    if (local) {
      const tpsAim = resolveTpsAim(local.x, local.z);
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
    // Screen-aligned isometric WASD: W=(-1,-1), S=(+1,+1), D=(+1,-1), A=(-1,+1)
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

  // Handle level-up keyboard shortcut immediately
  if (queuedCard !== undefined && state.phase === "levelup") {
    if (chooseUpgrade(state, LOCAL_PLAYER_ID, queuedCard)) {
      audio.play("powerup");
      if ((state.players[LOCAL_PLAYER_ID]?.pendingLevelUps.length ?? 0) === 0 && cameraMode === "tps") {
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

    const input: PlayerInput = {
      seq: inputSeq,
      moveX,
      moveZ,
      aimX: lastAimX,
      aimZ: lastAimZ,
      fire: autoFire || mouseDownLeft,
      megaphone: queuedMegaphone,
      dash: queuedDash,
      interact: keys.has("KeyF"),
      pickCardIndex: queuedCard,
    };
    queuedMegaphone = false;
    queuedDash = false;
    queuedCard = undefined;

    const events = stepSimulation(state, { [LOCAL_PLAYER_ID]: input }, FIXED_DT);
    vfx.consumeEvents(events);
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      if (ev.kind === "sfx") audio.play(ev.sound);
      else if (ev.kind === "shake") gameScene.addShake(ev.intensity);
      else if (ev.kind === "toast") hud.pushToast(ev.message, ev.accent);
    }
  }

  if (local) {
    if (cameraMode === "tps") {
      gameScene.updateTpsCamera(local.x, local.z, tpsYaw, tpsPitch, rawDt);
      gameScene.setReticle(lastAimX, lastAimZ, false);
    } else {
      gameScene.updateGameCamera(local.x, local.z, lastAimX, lastAimZ, rawDt);
      gameScene.setReticle(lastAimX, lastAimZ, state.phase === "playing");
    }
    gameScene.updateOcclusionFade(local.x, local.z, chunkRenderer.getFadeables());
  }

  syncEntities(rawDt, state.elapsed);
  vfx.sync(state, rawDt, state.elapsed, (x, y, z) => gameScene.worldToScreen(x, y, z));
  hud.setCameraMode(cameraMode, isPointerLocked(), tpsTargetLocked);
  hud.setThreatBleed(computeThreatBleed(state.elapsed));
  hud.setAudioStatus(audio.getStatus());
  hud.update(state, LOCAL_PLAYER_ID, computeCompass(), computeInteractPrompt());
  gameScene.render();
}

requestAnimationFrame(frame);
