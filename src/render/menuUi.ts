import { CHARACTERS, CHARACTER_ORDER } from "../game/characters";
import {
  ITEMS,
  ITEM_MAP,
  MAX_ITEM_LEVEL,
  MAX_PASSIVE_SLOTS,
  MAX_WEAPON_SLOTS,
  countOwned,
  describeLevel,
} from "../game/items";
import { sanitizePlayerName, type GameSettings } from "../game/settings";
import { PLAYER_ACCENT_COLORS } from "../game/simulation";
import { SYNERGIES, type SynergyDef } from "../game/synergies";
import type { CharacterId, ItemId, SynergyId } from "../game/types";
import type { LobbySnapshot, RoomSummary } from "../net/protocol";
import type { ConnectionStatus } from "../net/roomClient";
import { formatVersionLabel } from "../version";
import { bindFullscreenButton } from "./fullscreen";

export type MenuScreen = "main" | "single" | "multi" | "lobby" | "game";
export type CodexContext = { items: Record<ItemId, number>; synergies: SynergyId[] } | null;
export type DuoCodexStatus = "unlocked" | "ready" | "partial" | "locked";
type CodexTab = "weapon" | "passive" | "synergy";

export interface MenuUiCallbacks {
  onNavigate: (screen: "main" | "single" | "multi") => void;
  onSelectCharacter: (id: CharacterId) => void;
  onSeedChange: (seed: string) => void;
  onStartSolo: (seed: string) => void;
  onSettingsChange: (patch: Partial<GameSettings>) => void;
  onResetSettings: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onOpenCodex: () => void;
  onCloseCodex: () => void;
  onRetryConnect: () => void;
  onRefreshRooms: () => void;
  onCreateRoom: (opts: { roomName: string; isPublic: boolean; seed: string }) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleReady: () => void;
  onLobbySeedChange: (seed: string) => void;
  onStartCoop: () => void;
}

export function getDuoCodexStatus(syn: SynergyDef, ctx: CodexContext): DuoCodexStatus {
  if (!ctx) return "locked";
  if (ctx.synergies.includes(syn.id)) return "unlocked";
  const [a, b] = syn.requires;
  const aReady = (ctx.items[a] ?? 0) >= 2;
  const bReady = (ctx.items[b] ?? 0) >= 2;
  if (aReady && bReady) return "ready";
  if (aReady || bReady) return "partial";
  return "locked";
}

function randomSeedString(): string {
  return String(Math.floor(100000 + Math.random() * 899999));
}

function formatPrimarySummary(id: CharacterId): string {
  const p = CHARACTERS[id].primary;
  const parts = [`${p.damage} dmg`, `${p.rate.toFixed(1)}/s`];
  if (p.basePierce > 0) parts.push(`penetrare ${p.basePierce}`);
  if (p.stun > 0) parts.push(`stun ${p.stun.toFixed(1)}s`);
  if (p.splashRadius > 0) parts.push(`splash ${p.splashRadius}u`);
  return parts.join(" · ");
}

function formatSpecialSummary(id: CharacterId): string {
  const s = CHARACTERS[id].special;
  const parts = [`${s.damage} dmg`, `rază ${s.radius}u`, `CD ${s.cooldown}s`];
  if (s.heal > 0) parts.push(`+${s.heal} HP`);
  if (s.stun > 0) parts.push(`stun ${s.stun}s`);
  return parts.join(" · ");
}

const WEAPON_ITEMS = ITEMS.filter((i) => i.category === "weapon");
const PASSIVE_ITEMS = ITEMS.filter((i) => i.category === "passive");

export class MenuUi {
  private readonly root: HTMLElement;
  private readonly cb: MenuUiCallbacks;

  private selectedCharacter: CharacterId = "sosoaca";
  private codexTab: CodexTab = "weapon";
  private codexCtx: CodexContext = null;
  private createIsPublic = true;
  private connectionStatus: ConnectionStatus = "disconnected";
  private activeRoom: LobbySnapshot | null = null;
  private copyToastTimer: number | null = null;

  private readonly mainScreen: HTMLDivElement;
  private readonly singleScreen: HTMLDivElement;
  private readonly singleCharName: HTMLHeadingElement;
  private readonly singleCharRole: HTMLSpanElement;
  private readonly singleStatsEl: HTMLDivElement;
  private readonly singlePrimaryEl: HTMLDivElement;
  private readonly singleSpecialEl: HTMLDivElement;
  private readonly singleSeedInput: HTMLInputElement;

  private readonly multiScreen: HTMLDivElement;
  private readonly statusDot: HTMLSpanElement;
  private readonly statusText: HTMLSpanElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly multiErrorEl: HTMLDivElement;
  private readonly roomListEl: HTMLDivElement;
  private readonly playerNameInput: HTMLInputElement;
  private readonly joinCodeInput: HTMLInputElement;
  private readonly joinBtn: HTMLButtonElement;
  private readonly createNameInput: HTMLInputElement;
  private readonly createSeedInput: HTMLInputElement;
  private readonly visPublicBtn: HTMLButtonElement;
  private readonly visPrivateBtn: HTMLButtonElement;
  private readonly createBtn: HTMLButtonElement;

  private readonly lobbyScreen: HTMLDivElement;
  private readonly lobbyTitleEl: HTMLHeadingElement;
  private readonly lobbyCodeBtn: HTMLButtonElement;
  private readonly lobbyVisBadge: HTMLSpanElement;
  private readonly lobbyErrorEl: HTMLDivElement;
  private readonly lobbySlotsEl: HTMLDivElement;
  private readonly lobbyCharLabel: HTMLSpanElement;
  private readonly lobbySeedInput: HTMLInputElement;
  private readonly lobbySeedDice: HTMLButtonElement;
  private readonly lobbyReadyBtn: HTMLButtonElement;
  private readonly lobbyStartBtn: HTMLButtonElement;

  private readonly settingsModal: HTMLDivElement;
  private readonly volInput: HTMLInputElement;
  private readonly volLabel: HTMLSpanElement;
  private readonly muteCheck: HTMLInputElement;
  private readonly camIsoBtn: HTMLButtonElement;
  private readonly camTpsBtn: HTMLButtonElement;
  private readonly sensInput: HTMLInputElement;
  private readonly sensLabel: HTMLSpanElement;
  private readonly autoFireCheck: HTMLInputElement;
  private readonly bleedCheck: HTMLInputElement;
  private readonly shakeCheck: HTMLInputElement;
  private readonly fogCheck: HTMLInputElement;

  private readonly codexModal: HTMLDivElement;
  private readonly codexSummaryEl: HTMLDivElement;
  private readonly codexTabBtns: Record<CodexTab, HTMLButtonElement>;
  private readonly codexGridEl: HTMLDivElement;

  constructor(root: HTMLElement, initialSeed: string, initialSettings: GameSettings, cb: MenuUiCallbacks) {
    this.root = root;
    this.cb = cb;

    // 1. Main Menu (unobstructed live 3D Golden Hour scene)
    this.mainScreen = document.createElement("div");
    this.mainScreen.id = "ph-screen-main";
    this.mainScreen.className = "ph-menu-screen ph-menu-screen--main";
    this.mainScreen.innerHTML = `
      <div class="ph-main-header">
        <h1 class="ph-title ph-main-title">POLITICIANS HEAVEN</h1>
      </div>
      <div class="ph-main-actions">
        <button type="button" class="ph-btn ph-btn--primary ph-btn--lg" id="ph-nav-single">Single Player</button>
        <button type="button" class="ph-btn ph-btn--accent ph-btn--lg" id="ph-nav-multi">Multiplayer</button>
        <button type="button" class="ph-btn ph-btn--ghost ph-btn--lg" id="ph-nav-settings">⚙ Setări</button>
        <button type="button" class="ph-btn ph-btn--ghost ph-btn--lg" id="ph-nav-fullscreen"></button>
      </div>
      <div class="ph-main-version" id="ph-main-version"></div>
    `;
    bindFullscreenButton(this.mainScreen.querySelector("#ph-nav-fullscreen") as HTMLButtonElement);
    this.mainScreen.querySelector("#ph-main-version")!.textContent = formatVersionLabel();
    this.root.appendChild(this.mainScreen);
    this.mainScreen.querySelector("#ph-nav-single")!.addEventListener("click", () => this.cb.onNavigate("single"));
    this.mainScreen.querySelector("#ph-nav-multi")!.addEventListener("click", () => this.cb.onNavigate("multi"));
    this.mainScreen.querySelector("#ph-nav-settings")!.addEventListener("click", () => this.cb.onOpenSettings());

    // 2. Single Player (3D character showcase between left/right arrows + stats card underneath)
    this.singleScreen = document.createElement("div");
    this.singleScreen.id = "ph-screen-single";
    this.singleScreen.className = "ph-menu-screen ph-menu-screen--single";
    this.singleScreen.style.display = "none";
    this.singleScreen.innerHTML = `
      <div class="ph-top-nav">
        <button type="button" class="ph-btn ph-btn--ghost ph-btn--sm" id="ph-single-back">← Înapoi</button>
        <div class="ph-screen-heading">SINGLE PLAYER</div>
        <button type="button" class="ph-btn ph-btn--ghost ph-btn--sm" id="ph-single-codex">📖 Iteme</button>
      </div>
      <div class="ph-showcase-stage">
        <button type="button" class="ph-showcase-arrow" id="ph-char-prev" aria-label="Personajul anterior">◀</button>
        <button type="button" class="ph-showcase-arrow" id="ph-char-next" aria-label="Personajul următor">▶</button>
      </div>
      <div class="ph-showcase-card">
        <div class="ph-showcase-head">
          <h2 class="ph-showcase-name" id="ph-single-name"></h2>
          <span class="ph-role-pill" id="ph-single-role"></span>
        </div>
        <div class="ph-stat-chips" id="ph-single-stats"></div>
        <div class="ph-kit-grid">
          <div class="ph-kit-box" id="ph-single-primary"></div>
          <div class="ph-kit-box" id="ph-single-special"></div>
        </div>
        <div class="ph-showcase-footer">
          <label class="ph-seed-inline">
            <span>Seed</span>
            <input type="text" id="ph-single-seed" maxlength="24" autocomplete="off" />
            <button type="button" class="ph-icon-btn" id="ph-single-dice" title="Seed aleatoriu">🎲</button>
          </label>
          <button type="button" class="ph-btn ph-btn--primary ph-btn--lg" id="ph-single-start">JOACĂ</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.singleScreen);
    this.singleCharName = this.singleScreen.querySelector("#ph-single-name") as HTMLHeadingElement;
    this.singleCharRole = this.singleScreen.querySelector("#ph-single-role") as HTMLSpanElement;
    this.singleStatsEl = this.singleScreen.querySelector("#ph-single-stats") as HTMLDivElement;
    this.singlePrimaryEl = this.singleScreen.querySelector("#ph-single-primary") as HTMLDivElement;
    this.singleSpecialEl = this.singleScreen.querySelector("#ph-single-special") as HTMLDivElement;
    this.singleSeedInput = this.singleScreen.querySelector("#ph-single-seed") as HTMLInputElement;
    this.singleSeedInput.value = initialSeed;

    this.singleScreen.querySelector("#ph-single-back")!.addEventListener("click", () => this.cb.onNavigate("main"));
    this.singleScreen.querySelector("#ph-single-codex")!.addEventListener("click", () => this.cb.onOpenCodex());
    this.singleScreen.querySelector("#ph-char-prev")!.addEventListener("click", () => this.cycleCharacter(-1));
    this.singleScreen.querySelector("#ph-char-next")!.addEventListener("click", () => this.cycleCharacter(1));
    this.singleSeedInput.addEventListener("change", () => this.cb.onSeedChange(this.singleSeedInput.value));
    this.singleScreen.querySelector("#ph-single-dice")!.addEventListener("click", () => {
      const next = randomSeedString();
      this.singleSeedInput.value = next;
      this.cb.onSeedChange(next);
    });
    this.singleScreen.querySelector("#ph-single-start")!.addEventListener("click", () => {
      this.cb.onStartSolo(this.singleSeedInput.value);
    });

    // 3. Multiplayer (Room Browser + Create + Join by code)
    this.multiScreen = document.createElement("div");
    this.multiScreen.id = "ph-screen-multi";
    this.multiScreen.className = "ph-menu-screen ph-menu-screen--multi";
    this.multiScreen.style.display = "none";
    this.multiScreen.innerHTML = `
      <div class="ph-top-nav">
        <button type="button" class="ph-btn ph-btn--ghost ph-btn--sm" id="ph-multi-back">← Înapoi</button>
        <div class="ph-multi-title-wrap">
          <div class="ph-screen-heading">MULTIPLAYER · CO-OP</div>
          <div class="ph-status-badge" id="ph-mp-status">
            <span class="ph-status-dot" id="ph-mp-dot"></span>
            <span id="ph-mp-status-txt">Deconectat</span>
          </div>
          <button type="button" class="ph-btn ph-btn--ghost ph-btn--xs" id="ph-mp-retry" style="display:none">Reîncearcă</button>
        </div>
        <button type="button" class="ph-btn ph-btn--ghost ph-btn--sm" id="ph-multi-codex">📖 Iteme</button>
      </div>
      <div class="ph-error-banner" id="ph-multi-error" style="display:none"></div>
      <div class="ph-multi-panel">
        <section class="ph-panel-col">
          <div class="ph-col-head">
            <h3>Camere deschise</h3>
            <button type="button" class="ph-icon-btn" id="ph-mp-refresh" title="Actualizează lista">🔄</button>
          </div>
          <div class="ph-room-list" id="ph-room-list"></div>
        </section>
        <section class="ph-panel-col">
          <h3>Creează / Intră cu cod</h3>
          <label class="ph-field">
            <span>Nume jucător</span>
            <input type="text" id="ph-mp-name" maxlength="16" autocomplete="off" />
          </label>
          <div class="ph-divider"></div>
          <div class="ph-field">
            <span>Intră cu cod (4 litere)</span>
            <div class="ph-inline-row">
              <input type="text" id="ph-mp-code" maxlength="4" placeholder="ABCD" autocomplete="off" class="ph-code-input" />
              <button type="button" class="ph-btn ph-btn--accent ph-btn--sm" id="ph-mp-join">Intră</button>
            </div>
          </div>
          <div class="ph-divider"></div>
          <label class="ph-field">
            <span>Nume cameră (opțional)</span>
            <input type="text" id="ph-mp-room-name" maxlength="24" placeholder="Sala Parlamentului" autocomplete="off" />
          </label>
          <div class="ph-field">
            <span>Vizibilitate</span>
            <div class="ph-toggle-group">
              <button type="button" class="ph-seg-btn ph-seg-btn--active" id="ph-vis-pub">Publică</button>
              <button type="button" class="ph-seg-btn" id="ph-vis-priv">Privată (doar cu cod)</button>
            </div>
          </div>
          <label class="ph-field">
            <span>Seed (opțional)</span>
            <div class="ph-inline-row">
              <input type="text" id="ph-mp-seed" maxlength="24" autocomplete="off" />
              <button type="button" class="ph-icon-btn" id="ph-mp-dice" title="Seed aleatoriu">🎲</button>
            </div>
          </label>
          <button type="button" class="ph-btn ph-btn--primary" id="ph-mp-create">Creează cameră</button>
        </section>
      </div>
    `;
    this.root.appendChild(this.multiScreen);
    this.statusDot = this.multiScreen.querySelector("#ph-mp-dot") as HTMLSpanElement;
    this.statusText = this.multiScreen.querySelector("#ph-mp-status-txt") as HTMLSpanElement;
    this.retryBtn = this.multiScreen.querySelector("#ph-mp-retry") as HTMLButtonElement;
    this.multiErrorEl = this.multiScreen.querySelector("#ph-multi-error") as HTMLDivElement;
    this.roomListEl = this.multiScreen.querySelector("#ph-room-list") as HTMLDivElement;
    this.playerNameInput = this.multiScreen.querySelector("#ph-mp-name") as HTMLInputElement;
    this.joinCodeInput = this.multiScreen.querySelector("#ph-mp-code") as HTMLInputElement;
    this.joinBtn = this.multiScreen.querySelector("#ph-mp-join") as HTMLButtonElement;
    this.createNameInput = this.multiScreen.querySelector("#ph-mp-room-name") as HTMLInputElement;
    this.createSeedInput = this.multiScreen.querySelector("#ph-mp-seed") as HTMLInputElement;
    this.visPublicBtn = this.multiScreen.querySelector("#ph-vis-pub") as HTMLButtonElement;
    this.visPrivateBtn = this.multiScreen.querySelector("#ph-vis-priv") as HTMLButtonElement;
    this.createBtn = this.multiScreen.querySelector("#ph-mp-create") as HTMLButtonElement;

    this.multiScreen.querySelector("#ph-multi-back")!.addEventListener("click", () => this.cb.onNavigate("main"));
    this.multiScreen.querySelector("#ph-multi-codex")!.addEventListener("click", () => this.cb.onOpenCodex());
    this.retryBtn.addEventListener("click", () => this.cb.onRetryConnect());
    this.multiScreen.querySelector("#ph-mp-refresh")!.addEventListener("click", () => this.cb.onRefreshRooms());
    this.playerNameInput.addEventListener("input", () => {
      const cleaned = sanitizePlayerName(this.playerNameInput.value);
      this.cb.onSettingsChange({ playerName: cleaned });
    });
    this.playerNameInput.addEventListener("blur", () => {
      const cleaned = sanitizePlayerName(this.playerNameInput.value);
      this.playerNameInput.value = cleaned;
      this.cb.onSettingsChange({ playerName: cleaned });
    });
    this.joinCodeInput.addEventListener("input", () => {
      this.joinCodeInput.value = this.joinCodeInput.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    });
    this.joinBtn.addEventListener("click", () => {
      const code = this.joinCodeInput.value.trim().toUpperCase();
      if (code.length !== 4) {
        this.setError("Introdu un cod din 4 litere.");
        return;
      }
      this.cb.onJoinRoom(code);
    });
    this.visPublicBtn.addEventListener("click", () => {
      this.createIsPublic = true;
      this.visPublicBtn.classList.add("ph-seg-btn--active");
      this.visPrivateBtn.classList.remove("ph-seg-btn--active");
    });
    this.visPrivateBtn.addEventListener("click", () => {
      this.createIsPublic = false;
      this.visPrivateBtn.classList.add("ph-seg-btn--active");
      this.visPublicBtn.classList.remove("ph-seg-btn--active");
    });
    this.multiScreen.querySelector("#ph-mp-dice")!.addEventListener("click", () => {
      this.createSeedInput.value = randomSeedString();
    });
    this.createBtn.addEventListener("click", () => {
      this.cb.onCreateRoom({
        roomName: this.createNameInput.value.trim(),
        isPublic: this.createIsPublic,
        seed: this.createSeedInput.value.trim(),
      });
    });

    // 4. Lobby (1–4 players)
    this.lobbyScreen = document.createElement("div");
    this.lobbyScreen.id = "ph-screen-lobby";
    this.lobbyScreen.className = "ph-menu-screen ph-menu-screen--lobby";
    this.lobbyScreen.style.display = "none";
    this.lobbyScreen.innerHTML = `
      <div class="ph-top-nav">
        <button type="button" class="ph-btn ph-btn--ghost ph-btn--sm" id="ph-lobby-leave">← Părăsește camera</button>
        <div class="ph-lobby-head">
          <h2 class="ph-screen-heading" id="ph-lobby-title"></h2>
          <button type="button" class="ph-code-badge" id="ph-lobby-code" title="Click pentru a copia codul"></button>
          <span class="ph-role-pill" id="ph-lobby-vis"></span>
        </div>
        <button type="button" class="ph-btn ph-btn--ghost ph-btn--sm" id="ph-lobby-codex">📖 Iteme</button>
      </div>
      <div class="ph-error-banner" id="ph-lobby-error" style="display:none"></div>
      <div class="ph-lobby-spacer"></div>
      <div class="ph-lobby-panel">
        <div class="ph-lobby-slots" id="ph-lobby-slots"></div>
        <div class="ph-lobby-footer">
          <div class="ph-lobby-picker">
            <button type="button" class="ph-icon-btn" id="ph-lobby-prev" aria-label="Personajul anterior">◀</button>
            <span class="ph-lobby-char-label" id="ph-lobby-char"></span>
            <button type="button" class="ph-icon-btn" id="ph-lobby-next" aria-label="Personajul următor">▶</button>
          </div>
          <label class="ph-seed-inline">
            <span>Seed</span>
            <input type="text" id="ph-lobby-seed" maxlength="24" autocomplete="off" />
            <button type="button" class="ph-icon-btn" id="ph-lobby-dice" title="Seed aleatoriu">🎲</button>
          </label>
          <div class="ph-lobby-cta">
            <button type="button" class="ph-btn ph-btn--accent" id="ph-lobby-ready">Sunt gata</button>
            <button type="button" class="ph-btn ph-btn--primary" id="ph-lobby-start">Pornește meciul</button>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(this.lobbyScreen);
    this.lobbyTitleEl = this.lobbyScreen.querySelector("#ph-lobby-title") as HTMLHeadingElement;
    this.lobbyCodeBtn = this.lobbyScreen.querySelector("#ph-lobby-code") as HTMLButtonElement;
    this.lobbyVisBadge = this.lobbyScreen.querySelector("#ph-lobby-vis") as HTMLSpanElement;
    this.lobbyErrorEl = this.lobbyScreen.querySelector("#ph-lobby-error") as HTMLDivElement;
    this.lobbySlotsEl = this.lobbyScreen.querySelector("#ph-lobby-slots") as HTMLDivElement;
    this.lobbyCharLabel = this.lobbyScreen.querySelector("#ph-lobby-char") as HTMLSpanElement;
    this.lobbySeedInput = this.lobbyScreen.querySelector("#ph-lobby-seed") as HTMLInputElement;
    this.lobbySeedDice = this.lobbyScreen.querySelector("#ph-lobby-dice") as HTMLButtonElement;
    this.lobbyReadyBtn = this.lobbyScreen.querySelector("#ph-lobby-ready") as HTMLButtonElement;
    this.lobbyStartBtn = this.lobbyScreen.querySelector("#ph-lobby-start") as HTMLButtonElement;

    this.lobbyScreen.querySelector("#ph-lobby-leave")!.addEventListener("click", () => this.cb.onLeaveRoom());
    this.lobbyScreen.querySelector("#ph-lobby-codex")!.addEventListener("click", () => this.cb.onOpenCodex());
    this.lobbyScreen.querySelector("#ph-lobby-prev")!.addEventListener("click", () => this.cycleCharacter(-1));
    this.lobbyScreen.querySelector("#ph-lobby-next")!.addEventListener("click", () => this.cycleCharacter(1));
    this.lobbyCodeBtn.addEventListener("click", () => {
      const code = this.activeRoom?.code;
      if (!code) return;
      void navigator.clipboard?.writeText(code).catch(() => {});
      this.lobbyCodeBtn.textContent = "Cod copiat!";
      if (this.copyToastTimer !== null) window.clearTimeout(this.copyToastTimer);
      this.copyToastTimer = window.setTimeout(() => {
        this.copyToastTimer = null;
        if (this.activeRoom) this.lobbyCodeBtn.textContent = `Cod: ${this.activeRoom.code}`;
      }, 1400);
    });
    this.lobbySeedInput.addEventListener("change", () => this.cb.onLobbySeedChange(this.lobbySeedInput.value));
    this.lobbySeedDice.addEventListener("click", () => {
      const next = randomSeedString();
      this.lobbySeedInput.value = next;
      this.cb.onLobbySeedChange(next);
    });
    this.lobbyReadyBtn.addEventListener("click", () => this.cb.onToggleReady());
    this.lobbyStartBtn.addEventListener("click", () => this.cb.onStartCoop());

    // 5. Setări Modal
    this.settingsModal = document.createElement("div");
    this.settingsModal.id = "ph-modal-settings";
    this.settingsModal.className = "ph-overlay ph-modal ph-modal--top";
    this.settingsModal.style.display = "none";
    this.settingsModal.innerHTML = `
      <div class="ph-modal-box ph-settings-box">
        <div class="ph-modal-head">
          <h2 class="ph-modal-title">SETĂRI</h2>
          <button type="button" class="ph-icon-btn" id="ph-set-x" aria-label="Închide">✕</button>
        </div>
        <div class="ph-settings-list">
          <label class="ph-setting-row">
            <span>Volum general</span>
            <div class="ph-range-wrap">
              <input type="range" id="ph-set-vol" min="0" max="100" step="1" />
              <span class="ph-range-val" id="ph-set-vol-val">78%</span>
            </div>
          </label>
          <label class="ph-setting-row">
            <span>Sunet oprit (Mute)</span>
            <input type="checkbox" id="ph-set-mute" class="ph-check" />
          </label>
          <div class="ph-setting-row">
            <span>Cameră implicită</span>
            <div class="ph-toggle-group">
              <button type="button" class="ph-seg-btn" id="ph-set-cam-iso">Izometric</button>
              <button type="button" class="ph-seg-btn" id="ph-set-cam-tps">3rd-Person</button>
            </div>
          </div>
          <label class="ph-setting-row">
            <span>Sensibilitate mouse (3rd-Person)</span>
            <div class="ph-range-wrap">
              <input type="range" id="ph-set-sens" min="0.5" max="2.0" step="0.05" />
              <span class="ph-range-val" id="ph-set-sens-val">1.00×</span>
            </div>
          </label>
          <label class="ph-setting-row">
            <span>Auto-Foc implicit</span>
            <input type="checkbox" id="ph-set-auto" class="ph-check" />
          </label>
          <label class="ph-setting-row">
            <span>Alertă margine inamic în spate</span>
            <input type="checkbox" id="ph-set-bleed" class="ph-check" />
          </label>
          <label class="ph-setting-row">
            <span>Tremurat ecran (Screen Shake)</span>
            <input type="checkbox" id="ph-set-shake" class="ph-check" />
          </label>
          <label class="ph-setting-row">
            <span>Ceață atmosferică</span>
            <input type="checkbox" id="ph-set-fog" class="ph-check" />
          </label>
        </div>
        <div class="ph-modal-footer-row">
          <button type="button" class="ph-btn ph-btn--ghost ph-btn--sm" id="ph-set-reset">Resetează implicit</button>
          <button type="button" class="ph-btn ph-btn--primary ph-btn--sm" id="ph-set-close">Închide</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.settingsModal);
    this.volInput = this.settingsModal.querySelector("#ph-set-vol") as HTMLInputElement;
    this.volLabel = this.settingsModal.querySelector("#ph-set-vol-val") as HTMLSpanElement;
    this.muteCheck = this.settingsModal.querySelector("#ph-set-mute") as HTMLInputElement;
    this.camIsoBtn = this.settingsModal.querySelector("#ph-set-cam-iso") as HTMLButtonElement;
    this.camTpsBtn = this.settingsModal.querySelector("#ph-set-cam-tps") as HTMLButtonElement;
    this.sensInput = this.settingsModal.querySelector("#ph-set-sens") as HTMLInputElement;
    this.sensLabel = this.settingsModal.querySelector("#ph-set-sens-val") as HTMLSpanElement;
    this.autoFireCheck = this.settingsModal.querySelector("#ph-set-auto") as HTMLInputElement;
    this.bleedCheck = this.settingsModal.querySelector("#ph-set-bleed") as HTMLInputElement;
    this.shakeCheck = this.settingsModal.querySelector("#ph-set-shake") as HTMLInputElement;
    this.fogCheck = this.settingsModal.querySelector("#ph-set-fog") as HTMLInputElement;

    this.settingsModal.addEventListener("click", (e) => {
      if (e.target === this.settingsModal) this.cb.onCloseSettings();
    });
    this.settingsModal.querySelector("#ph-set-x")!.addEventListener("click", () => this.cb.onCloseSettings());
    this.settingsModal.querySelector("#ph-set-close")!.addEventListener("click", () => this.cb.onCloseSettings());
    this.settingsModal.querySelector("#ph-set-reset")!.addEventListener("click", () => this.cb.onResetSettings());
    this.volInput.addEventListener("input", () => {
      const pct = Number(this.volInput.value);
      this.volLabel.textContent = `${pct}%`;
      this.cb.onSettingsChange({ masterVolume: pct / 100 });
    });
    this.muteCheck.addEventListener("change", () => this.cb.onSettingsChange({ muted: this.muteCheck.checked }));
    this.camIsoBtn.addEventListener("click", () => this.cb.onSettingsChange({ defaultCamera: "iso" }));
    this.camTpsBtn.addEventListener("click", () => this.cb.onSettingsChange({ defaultCamera: "tps" }));
    this.sensInput.addEventListener("input", () => {
      const v = Number(this.sensInput.value);
      this.sensLabel.textContent = `${v.toFixed(2)}×`;
      this.cb.onSettingsChange({ mouseSensitivity: v });
    });
    this.autoFireCheck.addEventListener("change", () => this.cb.onSettingsChange({ defaultAutoFire: this.autoFireCheck.checked }));
    this.bleedCheck.addEventListener("change", () => this.cb.onSettingsChange({ threatBleed: this.bleedCheck.checked }));
    this.shakeCheck.addEventListener("change", () => this.cb.onSettingsChange({ screenShake: this.shakeCheck.checked }));
    this.fogCheck.addEventListener("change", () => this.cb.onSettingsChange({ atmosphericFog: this.fogCheck.checked }));

    // 6. Iteme / Codex Modal (20 Minutes Till Dawn style)
    this.codexModal = document.createElement("div");
    this.codexModal.id = "ph-modal-codex";
    this.codexModal.className = "ph-overlay ph-modal ph-modal--top";
    this.codexModal.style.display = "none";
    this.codexModal.innerHTML = `
      <div class="ph-modal-box ph-codex-box">
        <div class="ph-modal-head">
          <div>
            <h2 class="ph-modal-title">ENCICLOPEDIE ITEME</h2>
            <div class="ph-codex-summary" id="ph-codex-summary" style="display:none"></div>
          </div>
          <button type="button" class="ph-icon-btn" id="ph-codex-x" aria-label="Închide">✕</button>
        </div>
        <div class="ph-codex-tabs">
          <button type="button" class="ph-tab-btn ph-tab-btn--active" id="ph-tab-weapon">Arme (${WEAPON_ITEMS.length})</button>
          <button type="button" class="ph-tab-btn" id="ph-tab-passive">Pasive (${PASSIVE_ITEMS.length})</button>
          <button type="button" class="ph-tab-btn" id="ph-tab-synergy">Sinergii Duo (${SYNERGIES.length})</button>
        </div>
        <div class="ph-codex-grid" id="ph-codex-grid"></div>
      </div>
    `;
    this.root.appendChild(this.codexModal);
    this.codexSummaryEl = this.codexModal.querySelector("#ph-codex-summary") as HTMLDivElement;
    this.codexGridEl = this.codexModal.querySelector("#ph-codex-grid") as HTMLDivElement;
    this.codexTabBtns = {
      weapon: this.codexModal.querySelector("#ph-tab-weapon") as HTMLButtonElement,
      passive: this.codexModal.querySelector("#ph-tab-passive") as HTMLButtonElement,
      synergy: this.codexModal.querySelector("#ph-tab-synergy") as HTMLButtonElement,
    };
    this.codexModal.addEventListener("click", (e) => {
      if (e.target === this.codexModal) this.cb.onCloseCodex();
    });
    this.codexModal.querySelector("#ph-codex-x")!.addEventListener("click", () => this.cb.onCloseCodex());
    (["weapon", "passive", "synergy"] as const).forEach((tab) => {
      this.codexTabBtns[tab].addEventListener("click", () => {
        this.codexTab = tab;
        this.renderCodex();
      });
    });

    this.setSelectedCharacter(this.selectedCharacter);
    this.setSettings(initialSettings);
    this.setRooms([]);
  }

  setScreen(screen: MenuScreen): void {
    this.mainScreen.style.display = screen === "main" ? "flex" : "none";
    this.singleScreen.style.display = screen === "single" ? "flex" : "none";
    this.multiScreen.style.display = screen === "multi" ? "flex" : "none";
    this.lobbyScreen.style.display = screen === "lobby" ? "flex" : "none";
    if (screen !== "multi" && screen !== "lobby") {
      this.setError(null);
    }
  }

  setSelectedCharacter(id: CharacterId): void {
    this.selectedCharacter = id;
    const def = CHARACTERS[id];
    this.singleCharName.textContent = `${def.icon} ${def.name}`;
    this.singleCharRole.textContent = def.role;
    this.singleCharRole.style.borderColor = def.accent;
    this.lobbyCharLabel.textContent = `${def.icon} ${def.name} · ${def.role}`;

    const chips: string[] = [
      `❤️ ${def.maxHp} HP`,
      `🏃 ${def.moveSpeed.toFixed(1)} viteză`,
      `🛡️ ${Math.round((1 - def.damageTakenMult) * 100)}% rez.`,
    ];
    if (def.goldMult !== 1) chips.push(`🪙 ×${def.goldMult.toFixed(1)} aur`);
    if (def.magnetMult !== 1) chips.push(`🧲 ×${def.magnetMult.toFixed(1)} magnet`);
    if (def.primaryDamageMult !== 1) chips.push(`💥 ×${def.primaryDamageMult.toFixed(2)} dmg`);

    this.singleStatsEl.textContent = "";
    for (const label of chips) {
      const span = document.createElement("span");
      span.className = "ph-stat-chip";
      span.textContent = label;
      this.singleStatsEl.appendChild(span);
    }

    this.singlePrimaryEl.textContent = "";
    const pHead = document.createElement("div");
    pHead.className = "ph-kit-kicker";
    pHead.textContent = "ARMĂ DE BAZĂ (LMB / AUTO)";
    const pTitle = document.createElement("div");
    pTitle.className = "ph-kit-title";
    pTitle.textContent = `${def.primary.icon} ${def.primary.name}`;
    const pDesc = document.createElement("div");
    pDesc.className = "ph-kit-desc";
    pDesc.textContent = formatPrimarySummary(id);
    this.singlePrimaryEl.append(pHead, pTitle, pDesc);

    this.singleSpecialEl.textContent = "";
    const sHead = document.createElement("div");
    sHead.className = "ph-kit-kicker";
    sHead.textContent = "SPECIALĂ (RMB / E)";
    const sTitle = document.createElement("div");
    sTitle.className = "ph-kit-title";
    sTitle.textContent = `${def.special.icon} ${def.special.name}`;
    const sDesc = document.createElement("div");
    sDesc.className = "ph-kit-desc";
    sDesc.textContent = formatSpecialSummary(id);
    this.singleSpecialEl.append(sHead, sTitle, sDesc);
  }

  cycleCharacter(delta: -1 | 1): CharacterId {
    const idx = CHARACTER_ORDER.indexOf(this.selectedCharacter);
    const nextIdx = (idx + delta + CHARACTER_ORDER.length) % CHARACTER_ORDER.length;
    const next = CHARACTER_ORDER[nextIdx]!;
    this.setSelectedCharacter(next);
    this.cb.onSelectCharacter(next);
    return next;
  }

  setSeed(seed: string): void {
    this.singleSeedInput.value = seed;
  }

  setSettings(settings: GameSettings): void {
    const pct = Math.round(settings.masterVolume * 100);
    this.volInput.value = String(pct);
    this.volLabel.textContent = `${pct}%`;
    this.muteCheck.checked = settings.muted;
    this.camIsoBtn.classList.toggle("ph-seg-btn--active", settings.defaultCamera === "iso");
    this.camTpsBtn.classList.toggle("ph-seg-btn--active", settings.defaultCamera === "tps");
    this.sensInput.value = settings.mouseSensitivity.toFixed(2);
    this.sensLabel.textContent = `${settings.mouseSensitivity.toFixed(2)}×`;
    this.autoFireCheck.checked = settings.defaultAutoFire;
    this.bleedCheck.checked = settings.threatBleed;
    this.shakeCheck.checked = settings.screenShake;
    this.fogCheck.checked = settings.atmosphericFog;
    if (document.activeElement !== this.playerNameInput) {
      this.playerNameInput.value = settings.playerName;
    }
  }

  setSettingsOpen(open: boolean): void {
    this.settingsModal.style.display = open ? "flex" : "none";
  }

  setCodexOpen(open: boolean, ctx: CodexContext = null): void {
    this.codexCtx = ctx;
    this.codexModal.style.display = open ? "flex" : "none";
    if (open) this.renderCodex();
  }

  setConnectionStatus(status: ConnectionStatus, hostLabel: string, latencyMs: number | null): void {
    this.connectionStatus = status;
    this.statusDot.className = `ph-status-dot ph-status-dot--${status}`;
    if (status === "connected") {
      this.statusText.textContent = latencyMs !== null ? `Conectat · ${hostLabel} (${latencyMs} ms)` : `Conectat · ${hostLabel}`;
    } else if (status === "connecting") {
      this.statusText.textContent = `Se conectează la ${hostLabel}…`;
    } else if (status === "offline") {
      this.statusText.textContent = `Offline · ${hostLabel}`;
    } else {
      this.statusText.textContent = `Deconectat · ${hostLabel}`;
    }
    this.retryBtn.style.display = status === "offline" ? "inline-flex" : "none";
    const enabled = status === "connected";
    this.createBtn.disabled = !enabled;
    this.joinBtn.disabled = !enabled;
  }

  setRooms(rooms: RoomSummary[]): void {
    this.roomListEl.textContent = "";
    if (rooms.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ph-room-empty";
      empty.textContent = "Nicio cameră publică deschisă — creează una!";
      this.roomListEl.appendChild(empty);
      return;
    }
    for (const r of rooms) {
      const row = document.createElement("div");
      row.className = "ph-room-row";

      const info = document.createElement("div");
      info.className = "ph-room-info";
      const title = document.createElement("div");
      title.className = "ph-room-name";
      title.textContent = r.name;
      const meta = document.createElement("div");
      meta.className = "ph-room-meta";
      meta.textContent = `Host: ${r.hostName} · Cod: ${r.code} · ${r.playerCount}/${r.maxPlayers}`;
      info.append(title, meta);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ph-btn ph-btn--accent ph-btn--xs";
      btn.textContent = "Intră";
      btn.disabled = this.connectionStatus !== "connected";
      btn.addEventListener("click", () => this.cb.onJoinRoom(r.code));

      row.append(info, btn);
      this.roomListEl.appendChild(row);
    }
  }

  setError(message: string | null): void {
    const show = Boolean(message);
    this.multiErrorEl.style.display = show ? "block" : "none";
    this.lobbyErrorEl.style.display = show ? "block" : "none";
    this.multiErrorEl.textContent = message ?? "";
    this.lobbyErrorEl.textContent = message ?? "";
  }

  setLobby(room: LobbySnapshot | null, youId: string | null): void {
    this.activeRoom = room;
    if (!room) return;

    this.lobbyTitleEl.textContent = room.name;
    if (this.copyToastTimer === null) {
      this.lobbyCodeBtn.textContent = `Cod: ${room.code}`;
    }
    this.lobbyVisBadge.textContent = room.isPublic ? "Publică" : "Privată";

    const isHost = room.hostId === youId;
    if (document.activeElement !== this.lobbySeedInput) {
      this.lobbySeedInput.value = room.seed;
    }
    this.lobbySeedInput.readOnly = !isHost;
    this.lobbySeedDice.style.display = isHost ? "inline-flex" : "none";

    const me = room.members.find((m) => m.id === youId);
    if (me && me.characterId !== this.selectedCharacter) {
      this.setSelectedCharacter(me.characterId);
    }

    const bySlot = new Map(room.members.map((m) => [m.slot, m]));
    this.lobbySlotsEl.textContent = "";
    for (const slot of [0, 1, 2, 3] as const) {
      const card = document.createElement("div");
      const accent = PLAYER_ACCENT_COLORS[slot];
      const member = bySlot.get(slot);
      card.className = `ph-slot-card${member ? " ph-slot-card--filled" : ""}${member?.id === youId ? " ph-slot-card--you" : ""}`;
      card.style.borderColor = member ? member.accentColor : "rgba(255,255,255,0.14)";

      const tag = document.createElement("div");
      tag.className = "ph-slot-num";
      tag.style.color = accent;
      tag.textContent = `P${slot + 1}`;
      card.appendChild(tag);

      if (member) {
        const nameEl = document.createElement("div");
        nameEl.className = "ph-slot-name";
        nameEl.textContent = member.isHost ? `👑 ${member.name}` : member.name;
        const cDef = CHARACTERS[member.characterId];
        const charEl = document.createElement("div");
        charEl.className = "ph-slot-char";
        charEl.textContent = `${cDef.icon} ${cDef.name}`;
        const stateEl = document.createElement("div");
        stateEl.className = `ph-slot-state${member.ready ? " ph-slot-state--ready" : ""}`;
        stateEl.textContent = member.isHost ? "Host · Gata ✓" : member.ready ? "Gata ✓" : "Așteaptă…";
        card.append(nameEl, charEl, stateEl);
      } else {
        const empty = document.createElement("div");
        empty.className = "ph-slot-empty";
        empty.textContent = "Slot liber";
        card.appendChild(empty);
      }
      this.lobbySlotsEl.appendChild(card);
    }

    const readyCount = room.members.filter((m) => m.ready).length;
    const allGuestsReady = room.members.every((m) => m.isHost || m.ready);
    this.lobbyReadyBtn.style.display = isHost ? "none" : "inline-flex";
    if (!isHost && me) {
      this.lobbyReadyBtn.textContent = me.ready ? "Gata ✓ (Anulează)" : "Sunt gata";
      this.lobbyReadyBtn.className = `ph-btn ${me.ready ? "ph-btn--ghost" : "ph-btn--accent"}`;
    }
    this.lobbyStartBtn.style.display = isHost ? "inline-flex" : "none";
    this.lobbyStartBtn.disabled = room.members.length > 1 && !allGuestsReady;
    this.lobbyStartBtn.textContent =
      room.members.length > 1 && !allGuestsReady ? `Gata: ${readyCount}/${room.members.length}` : "Pornește meciul";
  }

  private renderCodex(): void {
    (["weapon", "passive", "synergy"] as const).forEach((tab) => {
      this.codexTabBtns[tab].classList.toggle("ph-tab-btn--active", tab === this.codexTab);
    });

    if (this.codexCtx) {
      this.codexSummaryEl.style.display = "flex";
      const wCnt = countOwned(this.codexCtx.items, "weapon");
      const pCnt = countOwned(this.codexCtx.items, "passive");
      const dCnt = this.codexCtx.synergies.length;
      this.codexSummaryEl.textContent = "";
      for (const txt of [
        `Arme ${wCnt}/${MAX_WEAPON_SLOTS}`,
        `Pasive ${pCnt}/${MAX_PASSIVE_SLOTS}`,
        `Duo ${dCnt}/${SYNERGIES.length}`,
      ]) {
        const pill = document.createElement("span");
        pill.className = "ph-stat-chip";
        pill.textContent = txt;
        this.codexSummaryEl.appendChild(pill);
      }
    } else {
      this.codexSummaryEl.style.display = "none";
    }

    this.codexGridEl.textContent = "";
    if (this.codexTab === "synergy") {
      for (const syn of SYNERGIES) {
        const status = getDuoCodexStatus(syn, this.codexCtx);
        const card = document.createElement("article");
        card.className = `ph-codex-card ph-codex-card--duo ph-codex-card--${status}`;
        card.style.setProperty("--card-accent", syn.accent);

        const head = document.createElement("div");
        head.className = "ph-codex-head";
        const title = document.createElement("h4");
        title.textContent = `${syn.icon} ${syn.name}`;
        head.appendChild(title);
        if (this.codexCtx) {
          const badge = document.createElement("span");
          badge.className = `ph-codex-badge ph-codex-badge--${status}`;
          badge.textContent =
            status === "unlocked"
              ? "DEBLOCAT"
              : status === "ready"
                ? "GATA (în pool)"
                : status === "partial"
                  ? "1/2"
                  : "0/2";
          head.appendChild(badge);
        }

        const reqRow = document.createElement("div");
        reqRow.className = "ph-codex-reqs";
        for (const reqId of syn.requires) {
          const def = ITEM_MAP[reqId];
          const lv = this.codexCtx ? (this.codexCtx.items[reqId] ?? 0) : 0;
          const pill = document.createElement("span");
          pill.className = `ph-stat-chip${this.codexCtx && lv >= 2 ? " ph-stat-chip--ok" : ""}`;
          pill.textContent = this.codexCtx ? `${def.icon} ${def.name} · Lv ${lv}/2` : `${def.icon} ${def.name} (Lv 2)`;
          reqRow.appendChild(pill);
        }

        const desc = document.createElement("p");
        desc.className = "ph-codex-desc";
        desc.textContent = syn.description;

        card.append(head, reqRow, desc);
        this.codexGridEl.appendChild(card);
      }
      return;
    }

    const list = this.codexTab === "weapon" ? WEAPON_ITEMS : PASSIVE_ITEMS;
    for (const def of list) {
      const ownedLv = this.codexCtx ? (this.codexCtx.items[def.id] ?? 0) : 0;
      const isMax = ownedLv >= MAX_ITEM_LEVEL;
      const card = document.createElement("article");
      card.className = `ph-codex-card${ownedLv > 0 ? " ph-codex-card--owned" : ""}${isMax ? " ph-codex-card--max" : ""}`;
      card.style.setProperty("--card-accent", def.accent);

      const head = document.createElement("div");
      head.className = "ph-codex-head";
      const title = document.createElement("h4");
      title.textContent = `${def.icon} ${def.name}`;
      const badge = document.createElement("span");
      badge.className = "ph-codex-badge";
      badge.textContent =
        this.codexCtx && ownedLv > 0 ? (isMax ? "MAX" : `Lv ${ownedLv}/${MAX_ITEM_LEVEL}`) : def.tag;
      head.append(title, badge);

      const ul = document.createElement("ul");
      ul.className = "ph-codex-levels";
      for (let lv = 1; lv <= MAX_ITEM_LEVEL; lv++) {
        const info = describeLevel(def.id, lv);
        const li = document.createElement("li");
        const isCurrent = this.codexCtx !== null && ownedLv === lv;
        const isNext = this.codexCtx !== null && !isMax && ownedLv + 1 === lv;
        if (isCurrent) li.className = "ph-lv-cur";
        else if (isNext) li.className = "ph-lv-next";
        else if (this.codexCtx !== null && lv < ownedLv) li.className = "ph-lv-done";

        const num = document.createElement("strong");
        num.textContent = `Lv ${lv}: `;
        li.append(num, document.createTextNode(info.summary));
        if (info.milestone) {
          const ms = document.createElement("span");
          ms.className = "ph-codex-milestone";
          ms.textContent = ` ${info.milestone}`;
          li.appendChild(ms);
        }
        ul.appendChild(li);
      }

      card.append(head, ul);
      this.codexGridEl.appendChild(card);
    }
  }
}
