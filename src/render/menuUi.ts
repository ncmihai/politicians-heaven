import { CHARACTERS, CHARACTER_ORDER } from "../game/characters";
import {
  countOwned,
  describeLevel,
  EVOLUTIONS,
  EVOLVED_LEVEL,
  ITEM_MAP,
  ITEMS,
  MAX_ITEM_LEVEL,
  MAX_PASSIVE_SLOTS,
  MAX_WEAPON_SLOTS,
} from "../game/items";
import { sanitizePlayerName, type GameSettings } from "../game/settings";
import { PLAYER_ACCENT_COLORS } from "../game/simulation";
import { dailySeed } from "../game/daily";
import { ENEMY_ARCHETYPES } from "../game/director";
import { DOSSIERS } from "../game/dossiers";
import { PLATFORMS } from "../game/platforms";
import { SYNERGIES, type SynergyDef } from "../game/synergies";
import type { CharacterId, EnemyKind, ItemId, SynergyId } from "../game/types";
import type { LobbySnapshot, RoomSummary } from "../net/protocol";
import type { ConnectionStatus } from "../net/roomClient";
import { formatVersionLabel } from "../version";
import { bindFullscreenButton } from "./fullscreen";
import { INK } from "./palette";
import { inkHtml, setInk } from "./print";

export type MenuScreen = "main" | "multi" | "lobby" | "game";
export type CodexContext = { items: Record<ItemId, number>; synergies: SynergyId[] } | null;
export type DuoCodexStatus = "unlocked" | "ready" | "partial" | "locked";
type CodexTab = "weapon" | "passive" | "synergy" | "platform" | "hunter";
const CODEX_TABS: readonly CodexTab[] = ["weapon", "passive", "synergy", "platform", "hunter"];

export interface MenuUiCallbacks {
  onNavigate: (screen: "main" | "multi") => void;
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
  /** Prints a candidate onto a canvas; `slip` (1 to 0) lets the two inks slide into place. */
  onPortrait: (canvas: HTMLCanvasElement, id: CharacterId, time: number, slip: number) => void;
  /** Prints somebody from the crowd, in the middle of what they do. */
  onHunter: (canvas: HTMLCanvasElement, kind: EnemyKind, dt: number) => void;
  /** A few minutes alone with one kind of enemy. */
  onRehearse: (kind: EnemyKind) => void;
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

/** 6.5 -> "6,5", the way numbers are written in Romanian. */
const num = (n: number): string => String(+n.toFixed(2)).replace(".", ",");

function formatPrimarySummary(id: CharacterId): string {
  const p = CHARACTERS[id].primary;
  const parts = [`${p.damage} damage`, `${num(p.rate)} pe secundă`];
  if (p.basePierce > 0) parts.push(p.basePierce === 1 ? "trece printr-un inamic" : `trece prin ${p.basePierce} inamici`);
  if (p.stun > 0) parts.push(`stun ${num(p.stun)} s`);
  if (p.splashRadius > 0) parts.push(`explozie de ${num(p.splashRadius)} m`);
  return parts.join(" · ");
}

function formatSpecialSummary(id: CharacterId): string {
  const s = CHARACTERS[id].special;
  const parts = [`${s.damage} damage`, `rază ${num(s.radius)} m`, `la ${num(s.cooldown)} s`];
  if (s.heal > 0) parts.push(`+${s.heal} viață`);
  if (s.stun > 0) parts.push(`stun ${num(s.stun)} s`);
  return parts.join(" · ");
}

const WEAPON_ITEMS = ITEMS.filter((i) => i.category === "weapon");
const PASSIVE_ITEMS = ITEMS.filter((i) => i.category === "passive");
const CODEX_TAB_LABEL: Record<CodexTab, string> = {
  weapon: `Arme (${WEAPON_ITEMS.length})`,
  passive: `Pasive (${PASSIVE_ITEMS.length})`,
  synergy: `Duo (${SYNERGIES.length})`,
  platform: `Platforme (${PLATFORMS.length})`,
  hunter: `Cine te vânează (${DOSSIERS.length})`,
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) setInk(node, text);
  return node;
}

/** One line of the character sheet: what it is, its name, what it does. */
function kitBox(kicker: string, title: string, text: string): HTMLDivElement {
  const box = el("div", "ph-kit-box");
  box.append(el("span", "ph-kit-kicker", kicker), el("b", "", title), el("p", "", text));
  return box;
}

interface Poster {
  id: CharacterId;
  root: HTMLButtonElement;
  canvas: HTMLCanvasElement;
}

/**
 * Everything outside a run. The game is an election campaign, so the first screen is a wall with the four candidates'
 * posters: pick one and play, without another screen in between.
 */
export class MenuUi {
  private readonly root: HTMLElement;
  private readonly cb: MenuUiCallbacks;

  private selectedCharacter: CharacterId = "sosoaca";
  private codexTab: CodexTab = "weapon";
  private codexPick = 0;
  private codexCtx: CodexContext = null;
  private createIsPublic = true;
  private connectionStatus: ConnectionStatus = "disconnected";
  private activeRoom: LobbySnapshot | null = null;
  private copyToastTimer: number | null = null;
  private screen: MenuScreen = "main";
  private clock = 0;
  /** 1 right after another candidate is picked, then 0: how far the inks still are from their place. */
  private slip = 0;
  private printedAt = "";

  private readonly mainScreen: HTMLDivElement;
  private readonly posters: Poster[] = [];
  private readonly bioEl: HTMLDivElement;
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
  private readonly lobbyPicks: HTMLButtonElement[] = [];
  private readonly lobbyTraitEl: HTMLParagraphElement;
  private readonly lobbySeedInput: HTMLInputElement;
  private readonly lobbySeedDice: HTMLButtonElement;
  private readonly lobbyReadyBtn: HTMLButtonElement;
  private readonly lobbyStartBtn: HTMLButtonElement;
  private lobbyPortraits: { canvas: HTMLCanvasElement; id: CharacterId }[] = [];
  private lobbySignature = "";

  private readonly settingsModal: HTMLDivElement;
  private readonly volInput: HTMLInputElement;
  private readonly volLabel: HTMLSpanElement;
  private readonly musicInput: HTMLInputElement;
  private readonly musicLabel: HTMLSpanElement;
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
  private readonly codexListEl: HTMLDivElement;
  private readonly codexPageEl: HTMLDivElement;

  constructor(root: HTMLElement, initialSeed: string, initialSettings: GameSettings, cb: MenuUiCallbacks) {
    this.root = root;
    this.cb = cb;

    // 1. The wall: title, buttons, four posters, and the sheet of whoever is picked
    this.mainScreen = document.createElement("div");
    this.mainScreen.id = "ph-screen-main";
    this.mainScreen.className = "ph-menu-screen ph-home";
    this.mainScreen.innerHTML = `
      <div class="ph-home-left">
        <h1 class="ph-logo">Politicians<br>Heaven</h1>
        <p class="ph-sticker">Alegeri anticipate în Rai</p>
        <button type="button" class="ph-btn ph-btn--go" id="ph-single-start">Joacă</button>
        <button type="button" class="ph-btn ph-btn--coalition" id="ph-nav-multi"><b>Coaliție</b><span>co-op, 2–4 jucători</span></button>
        <div class="ph-row">
          <button type="button" class="ph-btn ph-btn--sm" id="ph-single-codex">Arme și pasive</button>
          <button type="button" class="ph-btn ph-btn--sm" id="ph-nav-settings">Setări</button>
        </div>
        <button type="button" class="ph-btn ph-btn--sm" id="ph-nav-fullscreen"></button>
        <div class="ph-seed">
          <label for="ph-single-seed">Seed</label>
          <input type="text" id="ph-single-seed" maxlength="24" autocomplete="off" />
          <button type="button" class="ph-btn ph-btn--sm" id="ph-single-dice" title="Alt seed, la întâmplare">Altul</button>
          <button type="button" class="ph-btn ph-btn--sm" id="ph-single-daily" title="Aceeași hartă pentru toată lumea, azi">Al zilei</button>
        </div>
      </div>
      <div class="ph-home-right">
        <div class="ph-posters" id="ph-posters" role="group" aria-label="Alege candidatul"></div>
        <div class="ph-bio" id="ph-bio"></div>
      </div>
      <div class="ph-main-version" id="ph-main-version"></div>
    `;
    bindFullscreenButton(this.mainScreen.querySelector("#ph-nav-fullscreen") as HTMLButtonElement);
    this.mainScreen.querySelector("#ph-main-version")!.textContent = formatVersionLabel();
    this.root.appendChild(this.mainScreen);
    this.bioEl = this.mainScreen.querySelector("#ph-bio") as HTMLDivElement;
    this.singleSeedInput = this.mainScreen.querySelector("#ph-single-seed") as HTMLInputElement;
    this.singleSeedInput.value = initialSeed;

    const wall = this.mainScreen.querySelector("#ph-posters") as HTMLDivElement;
    CHARACTER_ORDER.forEach((id, i) => {
      const def = CHARACTERS[id];
      const poster = el("button", "ph-poster");
      poster.type = "button";
      const canvas = document.createElement("canvas");
      const label = el("span", "ph-poster-label");
      label.append(el("b", "", def.name), el("i", "", def.slogan));
      poster.append(canvas, el("span", "ph-poster-nr", String(i + 1)), label, el("span", "ph-stamp", "Votat"));
      poster.addEventListener("click", () => {
        if (id === this.selectedCharacter) return;
        this.setSelectedCharacter(id);
        this.cb.onSelectCharacter(id);
      });
      // a second click on your candidate starts the run
      poster.addEventListener("dblclick", () => this.cb.onStartSolo(this.singleSeedInput.value));
      wall.appendChild(poster);
      this.posters.push({ id, root: poster, canvas });
    });

    this.mainScreen.querySelector("#ph-single-start")!.addEventListener("click", () => this.cb.onStartSolo(this.singleSeedInput.value));
    this.mainScreen.querySelector("#ph-nav-multi")!.addEventListener("click", () => this.cb.onNavigate("multi"));
    this.mainScreen.querySelector("#ph-single-codex")!.addEventListener("click", () => this.cb.onOpenCodex());
    this.mainScreen.querySelector("#ph-nav-settings")!.addEventListener("click", () => this.cb.onOpenSettings());
    this.singleSeedInput.addEventListener("change", () => this.cb.onSeedChange(this.singleSeedInput.value));
    this.mainScreen.querySelector("#ph-single-dice")!.addEventListener("click", () => {
      this.singleSeedInput.value = randomSeedString();
      this.cb.onSeedChange(this.singleSeedInput.value);
    });
    this.mainScreen.querySelector("#ph-single-daily")!.addEventListener("click", () => {
      this.singleSeedInput.value = dailySeed();
      this.cb.onSeedChange(this.singleSeedInput.value);
    });

    // 2. Coalitions: open rooms, create one, or join by code
    this.multiScreen = document.createElement("div");
    this.multiScreen.id = "ph-screen-multi";
    this.multiScreen.className = "ph-menu-screen ph-multi";
    this.multiScreen.style.display = "none";
    this.multiScreen.innerHTML = `
      <div class="ph-top-nav">
        <button type="button" class="ph-btn ph-btn--sm" id="ph-multi-back">Înapoi</button>
        <h2 class="ph-screen-heading">Coaliții</h2>
        <div class="ph-status-badge" id="ph-mp-status">
          <span class="ph-status-dot" id="ph-mp-dot"></span>
          <span id="ph-mp-status-txt">Deconectat</span>
          <button type="button" class="ph-btn ph-btn--sm" id="ph-mp-retry" style="display:none">Reîncearcă</button>
        </div>
      </div>
      <div class="ph-error-banner" id="ph-multi-error" style="display:none"></div>
      <div class="ph-multi-panel">
        <section class="ph-sheet">
          <div class="ph-col-head">
            <h3>Coaliții deschise</h3>
            <button type="button" class="ph-btn ph-btn--sm" id="ph-mp-refresh">Actualizează</button>
          </div>
          <div class="ph-room-list" id="ph-room-list"></div>
        </section>
        <section class="ph-sheet">
          <label class="ph-field">
            <span>Numele tău</span>
            <input type="text" id="ph-mp-name" maxlength="16" autocomplete="off" />
          </label>
          <div class="ph-field">
            <span>Ai un cod?</span>
            <div class="ph-inline-row">
              <input type="text" id="ph-mp-code" maxlength="4" placeholder="ABCD" autocomplete="off" class="ph-code-input" />
              <button type="button" class="ph-btn ph-btn--red" id="ph-mp-join">Intră</button>
            </div>
          </div>
          <h3>Coaliție nouă</h3>
          <label class="ph-field">
            <span>Numele coaliției</span>
            <input type="text" id="ph-mp-room-name" maxlength="24" placeholder="Sala Parlamentului" autocomplete="off" />
          </label>
          <div class="ph-field">
            <span>Cine o vede</span>
            <div class="ph-toggle-group">
              <button type="button" class="ph-seg-btn ph-seg-btn--active" id="ph-vis-pub">Toată lumea</button>
              <button type="button" class="ph-seg-btn" id="ph-vis-priv">Doar cu cod</button>
            </div>
          </div>
          <div class="ph-field">
            <span>Seed (opțional)</span>
            <div class="ph-inline-row">
              <input type="text" id="ph-mp-seed" maxlength="24" autocomplete="off" />
              <button type="button" class="ph-btn ph-btn--sm" id="ph-mp-dice">Altul</button>
            </div>
          </div>
          <button type="button" class="ph-btn ph-btn--yellow" id="ph-mp-create">Creează coaliția</button>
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
    const join = (): void => {
      const code = this.joinCodeInput.value.trim().toUpperCase();
      if (code.length !== 4) {
        this.setError("Codul are 4 litere.");
        return;
      }
      this.cb.onJoinRoom(code);
    };
    this.joinBtn.addEventListener("click", join);
    this.joinCodeInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !this.joinBtn.disabled) join();
    });
    const setPublic = (isPublic: boolean): void => {
      this.createIsPublic = isPublic;
      this.visPublicBtn.classList.toggle("ph-seg-btn--active", isPublic);
      this.visPrivateBtn.classList.toggle("ph-seg-btn--active", !isPublic);
    };
    this.visPublicBtn.addEventListener("click", () => setPublic(true));
    this.visPrivateBtn.addEventListener("click", () => setPublic(false));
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

    // 3. Lobby: the coalition's own wall, one poster per player
    this.lobbyScreen = document.createElement("div");
    this.lobbyScreen.id = "ph-screen-lobby";
    this.lobbyScreen.className = "ph-menu-screen ph-lobby";
    this.lobbyScreen.style.display = "none";
    this.lobbyScreen.innerHTML = `
      <div class="ph-top-nav">
        <button type="button" class="ph-btn ph-btn--sm" id="ph-lobby-leave">Ieși din coaliție</button>
        <h2 class="ph-screen-heading" id="ph-lobby-title"></h2>
        <div class="ph-lobby-head">
          <span class="ph-tag" id="ph-lobby-vis"></span>
          <button type="button" class="ph-code-badge" id="ph-lobby-code" title="Apasă ca să copiezi codul"></button>
        </div>
      </div>
      <div class="ph-error-banner" id="ph-lobby-error" style="display:none"></div>
      <div class="ph-lobby-slots" id="ph-lobby-slots"></div>
      <div class="ph-sheet ph-lobby-panel">
        <div class="ph-lobby-picker" id="ph-lobby-picker" role="group" aria-label="Alege candidatul"></div>
        <p class="ph-lobby-trait" id="ph-lobby-trait"></p>
        <div class="ph-lobby-footer">
          <button type="button" class="ph-btn ph-btn--sm" id="ph-lobby-codex">Arme și pasive</button>
          <div class="ph-seed">
            <label for="ph-lobby-seed">Seed</label>
            <input type="text" id="ph-lobby-seed" maxlength="24" autocomplete="off" />
            <button type="button" class="ph-btn ph-btn--sm" id="ph-lobby-dice">Altul</button>
          </div>
          <button type="button" class="ph-btn ph-btn--red" id="ph-lobby-ready">Sunt gata</button>
          <button type="button" class="ph-btn ph-btn--yellow" id="ph-lobby-start">Pornește</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.lobbyScreen);
    this.lobbyTitleEl = this.lobbyScreen.querySelector("#ph-lobby-title") as HTMLHeadingElement;
    this.lobbyCodeBtn = this.lobbyScreen.querySelector("#ph-lobby-code") as HTMLButtonElement;
    this.lobbyVisBadge = this.lobbyScreen.querySelector("#ph-lobby-vis") as HTMLSpanElement;
    this.lobbyErrorEl = this.lobbyScreen.querySelector("#ph-lobby-error") as HTMLDivElement;
    this.lobbySlotsEl = this.lobbyScreen.querySelector("#ph-lobby-slots") as HTMLDivElement;
    this.lobbyTraitEl = this.lobbyScreen.querySelector("#ph-lobby-trait") as HTMLParagraphElement;
    this.lobbySeedInput = this.lobbyScreen.querySelector("#ph-lobby-seed") as HTMLInputElement;
    this.lobbySeedDice = this.lobbyScreen.querySelector("#ph-lobby-dice") as HTMLButtonElement;
    this.lobbyReadyBtn = this.lobbyScreen.querySelector("#ph-lobby-ready") as HTMLButtonElement;
    this.lobbyStartBtn = this.lobbyScreen.querySelector("#ph-lobby-start") as HTMLButtonElement;

    const picker = this.lobbyScreen.querySelector("#ph-lobby-picker") as HTMLDivElement;
    for (const id of CHARACTER_ORDER) {
      const btn = el("button", "ph-seg-btn", CHARACTERS[id].name);
      btn.type = "button";
      btn.dataset.id = id;
      btn.addEventListener("click", () => {
        if (id === this.selectedCharacter) return;
        this.setSelectedCharacter(id);
        this.cb.onSelectCharacter(id);
      });
      picker.appendChild(btn);
      this.lobbyPicks.push(btn);
    }
    this.lobbyScreen.querySelector("#ph-lobby-leave")!.addEventListener("click", () => this.cb.onLeaveRoom());
    this.lobbyScreen.querySelector("#ph-lobby-codex")!.addEventListener("click", () => this.cb.onOpenCodex());
    this.lobbyCodeBtn.addEventListener("click", () => {
      const code = this.activeRoom?.code;
      if (!code) return;
      void navigator.clipboard?.writeText(code).catch(() => {});
      this.lobbyCodeBtn.textContent = "Copiat!";
      if (this.copyToastTimer !== null) window.clearTimeout(this.copyToastTimer);
      this.copyToastTimer = window.setTimeout(() => {
        this.copyToastTimer = null;
        if (this.activeRoom) this.lobbyCodeBtn.textContent = this.activeRoom.code;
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

    // 4. Settings
    this.settingsModal = document.createElement("div");
    this.settingsModal.id = "ph-modal-settings";
    this.settingsModal.className = "ph-overlay ph-modal ph-modal--top";
    this.settingsModal.style.display = "none";
    this.settingsModal.innerHTML = `
      <div class="ph-modal-box ph-settings-box">
        <div class="ph-modal-head">
          <h2 class="ph-modal-title">Setări</h2>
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
            <span>Muzica</span>
            <div class="ph-range-wrap">
              <input type="range" id="ph-set-music" min="0" max="100" step="1" />
              <span class="ph-range-val" id="ph-set-music-val">60%</span>
            </div>
          </label>
          <label class="ph-setting-row">
            <span>Fără sunet</span>
            <input type="checkbox" id="ph-set-mute" class="ph-check" />
          </label>
          <div class="ph-setting-row">
            <span>Camera la început</span>
            <div class="ph-toggle-group">
              <button type="button" class="ph-seg-btn" id="ph-set-cam-iso">Izometric</button>
              <button type="button" class="ph-seg-btn" id="ph-set-cam-tps">Persoana a treia</button>
            </div>
          </div>
          <label class="ph-setting-row">
            <span>Sensibilitatea mouse-ului</span>
            <div class="ph-range-wrap">
              <input type="range" id="ph-set-sens" min="0.5" max="2.0" step="0.05" />
              <span class="ph-range-val" id="ph-set-sens-val">1.00×</span>
            </div>
          </label>
          <label class="ph-setting-row">
            <span>Trage singur</span>
            <input type="checkbox" id="ph-set-auto" class="ph-check" />
          </label>
          <label class="ph-setting-row">
            <span>Avertizare când vin din spate</span>
            <input type="checkbox" id="ph-set-bleed" class="ph-check" />
          </label>
          <label class="ph-setting-row">
            <span>Tremurul ecranului</span>
            <input type="checkbox" id="ph-set-shake" class="ph-check" />
          </label>
          <label class="ph-setting-row">
            <span>Ceață în depărtare</span>
            <input type="checkbox" id="ph-set-fog" class="ph-check" />
          </label>
        </div>
        <div class="ph-modal-footer-row">
          <button type="button" class="ph-btn ph-btn--ghost ph-btn--sm" id="ph-set-reset">Cum era la început</button>
          <button type="button" class="ph-btn ph-btn--primary ph-btn--sm" id="ph-set-close">Închide</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.settingsModal);
    this.volInput = this.settingsModal.querySelector("#ph-set-vol") as HTMLInputElement;
    this.volLabel = this.settingsModal.querySelector("#ph-set-vol-val") as HTMLSpanElement;
    this.musicInput = this.settingsModal.querySelector("#ph-set-music") as HTMLInputElement;
    this.musicLabel = this.settingsModal.querySelector("#ph-set-music-val") as HTMLSpanElement;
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
    this.musicInput.addEventListener("input", () => {
      const pct = Number(this.musicInput.value);
      this.musicLabel.textContent = `${pct}%`;
      this.cb.onSettingsChange({ musicVolume: pct / 100 });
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

    // 5. Monitorul Oficial: a list to pick from, and one page for whatever is picked
    this.codexModal = document.createElement("div");
    this.codexModal.id = "ph-modal-codex";
    this.codexModal.className = "ph-overlay ph-modal ph-modal--top";
    this.codexModal.style.display = "none";
    this.codexModal.innerHTML = `
      <div class="ph-modal-box ph-codex-box">
        <div class="ph-modal-head">
          <h2 class="ph-modal-title">Monitorul Oficial</h2>
          <div class="ph-codex-summary" id="ph-codex-summary" style="display:none"></div>
          <button type="button" class="ph-btn ph-btn--sm" id="ph-codex-x">Închide</button>
        </div>
        <div class="ph-codex-tabs">
          ${CODEX_TABS.map((tab) => `<button type="button" class="ph-seg-btn" id="ph-tab-${tab}">${CODEX_TAB_LABEL[tab]}</button>`).join("")}
        </div>
        <div class="ph-codex-body">
          <div class="ph-codex-list" id="ph-codex-list"></div>
          <div class="ph-codex-page" id="ph-codex-page"></div>
        </div>
      </div>
    `;
    this.root.appendChild(this.codexModal);
    this.codexSummaryEl = this.codexModal.querySelector("#ph-codex-summary") as HTMLDivElement;
    this.codexListEl = this.codexModal.querySelector("#ph-codex-list") as HTMLDivElement;
    this.codexPageEl = this.codexModal.querySelector("#ph-codex-page") as HTMLDivElement;
    const tabBtn = (tab: CodexTab): HTMLButtonElement => this.codexModal.querySelector(`#ph-tab-${tab}`) as HTMLButtonElement;
    this.codexTabBtns = { weapon: tabBtn("weapon"), passive: tabBtn("passive"), synergy: tabBtn("synergy"), platform: tabBtn("platform"), hunter: tabBtn("hunter") };
    this.codexModal.addEventListener("click", (e) => {
      if (e.target === this.codexModal) this.cb.onCloseCodex();
    });
    this.codexModal.querySelector("#ph-codex-x")!.addEventListener("click", () => this.cb.onCloseCodex());
    CODEX_TABS.forEach((tab) => {
      this.codexTabBtns[tab].addEventListener("click", () => {
        this.codexTab = tab;
        this.codexPick = 0;
        this.renderCodex();
      });
    });

    this.setSelectedCharacter(this.selectedCharacter);
    this.setSettings(initialSettings);
    this.setRooms([]);
  }

  setScreen(screen: MenuScreen): void {
    this.screen = screen;
    this.mainScreen.style.display = screen === "main" ? "flex" : "none";
    this.multiScreen.style.display = screen === "multi" ? "flex" : "none";
    this.lobbyScreen.style.display = screen === "lobby" ? "flex" : "none";
    this.printedAt = "";
    if (screen !== "multi" && screen !== "lobby") {
      this.setError(null);
    }
  }

  /** Once per frame while a menu is on screen: your candidate sways, the other posters are printed once per size. */
  tick(dt: number): void {
    if (this.screen !== "main" && this.screen !== "lobby") return;
    this.clock += dt;
    this.slip = Math.max(0, this.slip - dt / 0.4);
    const sheets = this.screen === "main" ? this.posters.map(({ canvas, id }) => ({ canvas, id })) : this.lobbyPortraits;
    const size = `${this.screen}|${window.innerWidth}x${window.innerHeight}|${window.devicePixelRatio}|${this.lobbySignature}|${this.selectedCharacter}`;
    const reprint = size !== this.printedAt;
    this.printedAt = size;
    for (const { canvas, id } of sheets) {
      const mine = id === this.selectedCharacter;
      if (mine) this.cb.onPortrait(canvas, id, this.clock, this.slip * this.slip);
      else if (reprint) this.cb.onPortrait(canvas, id, 0, 0);
    }
  }

  setSelectedCharacter(id: CharacterId): void {
    if (id !== this.selectedCharacter) this.slip = 1;
    this.selectedCharacter = id;
    const def = CHARACTERS[id];
    for (const poster of this.posters) poster.root.setAttribute("aria-pressed", String(poster.id === id));
    for (const btn of this.lobbyPicks) btn.classList.toggle("ph-seg-btn--active", btn.dataset.id === id);
    setInk(this.lobbyTraitEl, `${def.trait.icon} ${def.trait.name}: ${def.trait.text}`);

    const chips: string[] = [`${def.maxHp} viață`, `viteză ${def.moveSpeed.toFixed(1)}`];
    if (def.damageTakenMult !== 1) chips.push(`încasează cu ${Math.round((1 - def.damageTakenMult) * 100)}% mai puțin`);
    if (def.primaryDamageMult !== 1) chips.push(`+${Math.round((def.primaryDamageMult - 1) * 100)}% la arma de bază`);
    const facts = el("div", "ph-bio-facts");
    facts.append(el("span", "ph-tag", def.role), ...chips.map((c) => el("span", "ph-fact", c)));
    const kit = el("div", "ph-kit");
    kit.append(
      kitBox("Arma de bază", `${def.primary.icon} ${def.primary.name}`, formatPrimarySummary(id)),
      kitBox("Speciala · click dreapta sau E", `${def.special.icon} ${def.special.name}`, formatSpecialSummary(id)),
      kitBox("Doar la el", `${def.trait.icon} ${def.trait.name}`, def.trait.text),
    );
    if (id === "sosoaca") kit.lastElementChild!.firstElementChild!.textContent = "Doar la ea";
    this.bioEl.replaceChildren(facts, kit);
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
    const music = Math.round(settings.musicVolume * 100);
    this.musicInput.value = String(music);
    this.musicLabel.textContent = `${music}%`;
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
      this.statusText.textContent = latencyMs !== null ? `Conectat · ${latencyMs} ms` : "Conectat";
    } else if (status === "connecting") {
      this.statusText.textContent = `Se conectează la ${hostLabel}…`;
    } else if (status === "offline") {
      this.statusText.textContent = `Serverul nu răspunde · ${hostLabel}`;
    } else {
      this.statusText.textContent = "Deconectat";
    }
    this.retryBtn.style.display = status === "offline" ? "inline-flex" : "none";
    const enabled = status === "connected";
    this.createBtn.disabled = !enabled;
    this.joinBtn.disabled = !enabled;
  }

  setRooms(rooms: RoomSummary[]): void {
    this.roomListEl.textContent = "";
    if (rooms.length === 0) {
      this.roomListEl.appendChild(el("p", "ph-room-empty", "Nicio coaliție deschisă. Fă tu una!"));
      return;
    }
    for (const r of rooms) {
      const row = el("div", "ph-room-row");
      const info = document.createElement("div");
      const title = document.createElement("b");
      title.textContent = r.name;
      const meta = document.createElement("span");
      meta.textContent = `${r.hostName} · ${r.playerCount} din ${r.maxPlayers} · cod ${r.code}`;
      info.append(title, meta);
      const btn = el("button", "ph-btn ph-btn--sm ph-btn--red", "Intră");
      btn.type = "button";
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
    if (this.copyToastTimer === null) this.lobbyCodeBtn.textContent = room.code;
    this.lobbyVisBadge.textContent = room.isPublic ? "O vede toată lumea" : "Doar cu cod";

    const isHost = room.hostId === youId;
    if (document.activeElement !== this.lobbySeedInput) {
      this.lobbySeedInput.value = room.seed;
    }
    this.lobbySeedInput.readOnly = !isHost;
    this.lobbySeedDice.style.display = isHost ? "" : "none";

    const me = room.members.find((m) => m.id === youId);
    if (me && me.characterId !== this.selectedCharacter) {
      this.setSelectedCharacter(me.characterId);
    }

    const signature = room.members.map((m) => `${m.slot}:${m.id}:${m.name}:${m.characterId}:${m.ready}:${m.isHost}`).join("|");
    if (signature !== this.lobbySignature) {
      this.lobbySignature = signature;
      this.lobbyPortraits = [];
      const bySlot = new Map(room.members.map((m) => [m.slot, m]));
      this.lobbySlotsEl.textContent = "";
      for (const slot of [0, 1, 2, 3] as const) {
        const member = bySlot.get(slot);
        const poster = el("div", `ph-poster${member ? "" : " ph-poster--free"}`);
        poster.style.setProperty("--slot", PLAYER_ACCENT_COLORS[slot]);
        if (member) {
          const canvas = document.createElement("canvas");
          this.lobbyPortraits.push({ canvas, id: member.characterId });
          const label = el("span", "ph-poster-label");
          const name = document.createElement("b");
          name.textContent = member.id === youId ? `${member.name} (tu)` : member.name;
          label.append(name, el("i", "", `${CHARACTERS[member.characterId].name}${member.isHost ? ", conduce coaliția" : ""}`));
          poster.append(canvas, el("span", "ph-poster-nr", String(slot + 1)), label);
          if (member.ready || member.isHost) poster.append(el("span", "ph-stamp", "Gata"));
          if (member.ready || member.isHost) poster.setAttribute("aria-pressed", "true");
        } else {
          poster.append(el("span", "ph-poster-label", "Loc liber"));
        }
        this.lobbySlotsEl.appendChild(poster);
      }
    }

    const readyCount = room.members.filter((m) => m.ready).length;
    const allGuestsReady = room.members.every((m) => m.isHost || m.ready);
    this.lobbyReadyBtn.style.display = isHost ? "none" : "";
    if (!isHost && me) this.lobbyReadyBtn.textContent = me.ready ? "Nu mai sunt gata" : "Sunt gata";
    this.lobbyStartBtn.style.display = isHost ? "" : "none";
    this.lobbyStartBtn.disabled = room.members.length > 1 && !allGuestsReady;
    this.lobbyStartBtn.textContent = room.members.length > 1 && !allGuestsReady ? `Gata: ${readyCount} din ${room.members.length}` : "Pornește";
  }

  /** Name, icon and state of every entry in the open tab. */
  private codexEntries(): { icon: string; name: string; mark: string; page: () => Node[] }[] {
    const ctx = this.codexCtx;
    if (this.codexTab === "hunter") {
      return DOSSIERS.map((d) => ({
        icon: d.icon,
        name: ENEMY_ARCHETYPES[d.kind].name,
        mark: d.where === "Peste tot" ? "" : d.where.split(",")[0]!,
        page: () => {
          const sheet = el("div", "ph-hunter");
          this.hunter = { canvas: el("canvas", "ph-hunter-photo"), kind: d.kind };
          const facts = el("div", "ph-hunter-facts");
          facts.append(el("b", "", "Ce face"), el("p", "", d.does), el("b", "", "Cum scapi"), el("p", "", d.answer), el("b", "", "De unde vine"), el("p", "ph-note", d.real));
          sheet.append(this.hunter.canvas, facts);
          const out: Node[] = [el("span", "ph-tag", d.where), sheet];
          // Somebody in the middle of a run has other things to do
          if (this.screen === "main") {
            const btn = el("button", "ph-btn", "Probează");
            btn.type = "button";
            btn.addEventListener("click", () => this.cb.onRehearse(d.kind));
            const row = el("div", "ph-hunter-try");
            row.append(btn, el("span", "ph-note", "Doar voi doi, în fața Gării de Nord. La probă nu cade nimeni."));
            out.push(row);
          }
          return out;
        },
      }));
    }
    if (this.codexTab === "platform") {
      return PLATFORMS.map((def) => ({
        icon: def.icon,
        name: def.name,
        mark: "",
        page: () => [
          el("p", "ph-codex-lead", def.play),
          el("p", "ph-good", `▲ ${def.good}`),
          el("p", "ph-bad", `▼ ${def.bad}`),
          el("p", "ph-note", "Platforma o alegi la nivelul 3 și o ții toată partida."),
        ],
      }));
    }
    if (this.codexTab === "synergy") {
      return SYNERGIES.map((syn) => {
        const status = getDuoCodexStatus(syn, ctx);
        const mark = !ctx ? "" : status === "unlocked" ? "ACTIV" : status === "locked" ? "" : status === "ready" ? "GATA" : "1 din 2";
        return {
          icon: syn.icon,
          name: syn.name,
          mark,
          page: () => {
            const needs = el("div", "ph-codex-needs");
            syn.requires.forEach((id, i) => {
              if (i > 0) needs.append(el("span", "ph-plus", "+"));
              const lv = ctx ? (ctx.items[id] ?? 0) : 0;
              needs.append(el("span", `ph-fact${ctx && lv >= 2 ? " ph-fact--ok" : ""}`, `${ITEM_MAP[id].icon} ${ITEM_MAP[id].name}, nivel 2`));
            });
            return [el("p", "ph-codex-lead", syn.description), needs, el("p", "ph-note", "Un Duo pornește singur când ai amândouă la nivelul 2.")];
          },
        };
      });
    }
    return (this.codexTab === "weapon" ? WEAPON_ITEMS : PASSIVE_ITEMS).map((def) => {
      const owned = ctx ? (ctx.items[def.id] ?? 0) : 0;
      const evo = EVOLUTIONS[def.id];
      return {
        icon: def.icon,
        name: def.name,
        mark: owned >= EVOLVED_LEVEL ? "EVO" : owned >= MAX_ITEM_LEVEL ? "MAX" : owned > 0 ? `nivel ${owned}` : "",
        page: () => {
          const levels = el("ol", "ph-codex-levels");
          for (let lv = 1; lv <= MAX_ITEM_LEVEL; lv++) {
            const info = describeLevel(def.id, lv);
            const li = el("li", lv <= owned ? "ph-lv-done" : "", info.summary);
            if (info.milestone) li.append(el("b", "", info.milestone.replace(/^(PRAG|MAX) Lv \d: /, "")));
            levels.append(li);
          }
          const out: Node[] = [el("span", "ph-tag", def.tag), el("p", "ph-codex-lead", def.description), levels];
          if (evo) {
            const box = el("div", `ph-codex-evo${owned >= EVOLVED_LEVEL ? " ph-codex-evo--on" : ""}`);
            box.append(
              el("b", "", `${evo.icon} ${evo.name}`),
              el("p", "", evo.description),
              el("span", "ph-note", `Evoluează la nivelul 5, dacă ai și ${ITEM_MAP[evo.needs].icon} ${ITEM_MAP[evo.needs].name}.`),
            );
            out.push(box);
          }
          return out;
        },
      };
    });
  }

  /** Whoever is on the open page, and the picture of them, which moves. */
  private hunter: { canvas: HTMLCanvasElement; kind: EnemyKind } | null = null;

  /** Once per frame, in the menu and in a run: the open page of the Monitorul Oficial may have a living picture on it. */
  tickCodex(dt: number): void {
    if (this.hunter && this.codexModal.style.display !== "none" && this.hunter.canvas.isConnected) this.cb.onHunter(this.hunter.canvas, this.hunter.kind, dt);
  }

  private renderCodex(): void {
    this.hunter = null;
    CODEX_TABS.forEach((tab) => {
      this.codexTabBtns[tab].classList.toggle("ph-seg-btn--active", tab === this.codexTab);
    });
    this.codexSummaryEl.style.display = this.codexCtx ? "" : "none";
    if (this.codexCtx) {
      const { items, synergies } = this.codexCtx;
      this.codexSummaryEl.textContent = `Ai ${countOwned(items, "weapon")} din ${MAX_WEAPON_SLOTS} arme, ${countOwned(items, "passive")} din ${MAX_PASSIVE_SLOTS} pasive și ${synergies.length} Duo.`;
    }

    const entries = this.codexEntries();
    this.codexListEl.replaceChildren(
      ...entries.map((entry, i) => {
        const btn = el("button", `ph-codex-item${i === this.codexPick ? " ph-codex-item--on" : ""}`);
        btn.type = "button";
        btn.append(el("span", "ph-codex-icon", entry.icon), el("b", "", entry.name));
        if (entry.mark) btn.append(el("i", "", entry.mark));
        btn.addEventListener("click", () => {
          this.codexPick = i;
          this.renderCodex();
        });
        return btn;
      }),
    );
    const open = entries[this.codexPick]!;
    const title = el("h3", "");
    title.innerHTML = inkHtml(open.icon, INK.navy);
    title.append(` ${open.name}`);
    this.codexPageEl.replaceChildren(title, ...open.page());
  }
}
