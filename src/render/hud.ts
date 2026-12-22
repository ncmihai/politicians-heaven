import { CHARACTERS } from "../game/characters";
import { ENEMY_ARCHETYPES, getDifficultyTier, getStageConfig } from "../game/director";
import {
  ITEM_MAP,
  MAX_ITEM_LEVEL,
  MAX_PASSIVE_SLOTS,
  MAX_WEAPON_SLOTS,
  computePlayerStats,
  describeLevel,
} from "../game/items";
import { REVIVE_DURATION } from "../game/simulation";
import { SYNERGY_MAP } from "../game/synergies";
import type { BiomeKind, CharacterId, ItemId, RunPhase, RunState, UpgradeChoice } from "../game/types";
import { sampleBiomeAtWorld } from "../game/worldGen";
import { bindFullscreenButton } from "./fullscreen";

const BIOME_LABELS: Record<BiomeKind, string> = {
  plaza: "🏛 Piața Centrală",
  city: "🏙 București",
  countryside: "🌾 La Țară",
  mountain: "🏔 Munte · Stațiune",
  teleporter: "⚡ Sanctuar",
};

export interface HudCallbacks {
  onPickCard: (cardIndex: 0 | 1 | 2) => void;
  onResume: () => void;
  onOpenSettings: () => void;
  onOpenCodex: () => void;
  onAdvanceStage: () => void;
  onMenu: () => void;
  onLeaveRoom: () => void;
  onReturnLobby: () => void;
  onRestartSameSeed: () => void;
  onNewRun: () => void;
  onToggleMute: () => void;
  onToggleAutoFire: () => void;
  onToggleCamera: () => void;
  onTogglePause: () => void;
}

export interface ThreatBleed {
  bottom: number;
  bottomLeft: number;
  bottomRight: number;
}

export interface CompassInfo {
  visible: boolean;
  screenX: number;
  screenY: number;
  angleRad: number;
  distanceMeters: number;
  activated: boolean;
}

export interface DownedIndicator {
  id: string;
  name: string;
  accentColor: string;
  screenX: number;
  screenY: number;
  distanceMeters: number;
}

export interface HudSessionView {
  mode: "solo" | "coop";
  isHost: boolean;
  localPauseOpen: boolean;
  downedAllies: DownedIndicator[];
}

export function resolvePauseView(
  session: HudSessionView,
  phase: RunPhase,
): { visible: boolean; title: string; showLiveBadge: boolean; isCoop: boolean } {
  if (session.mode === "coop") {
    return {
      visible: session.localPauseOpen && phase === "playing",
      title: "MENIU",
      showLiveBadge: true,
      isCoop: true,
    };
  }
  return {
    visible: phase === "paused",
    title: "PAUZĂ",
    showLiveBadge: false,
    isCoop: false,
  };
}

export function resolveHostControls(
  mode: "solo" | "coop",
  isHost: boolean,
  phase: RunPhase,
): { canAct: boolean; showWaiting: boolean; showReturnLobby: boolean } {
  if (mode === "solo") {
    return { canAct: true, showWaiting: false, showReturnLobby: false };
  }
  const canAct = isHost;
  const endOrStage = phase === "stageclear" || phase === "victory" || phase === "defeat";
  return { canAct, showWaiting: !canAct && endOrStage, showReturnLobby: canAct && endOrStage };
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export class HudController {
  private readonly root: HTMLElement;
  private readonly cb: HudCallbacks;

  private readonly hudLayer: HTMLDivElement;
  private readonly diffBadge: HTMLDivElement;
  private readonly stagePill: HTMLDivElement;
  private readonly biomePill: HTMLDivElement;
  private readonly clockEl: HTMLSpanElement;
  private readonly levelEl: HTMLSpanElement;
  private readonly xpFill: HTMLDivElement;
  private readonly goldEl: HTMLSpanElement;
  private readonly killsEl: HTMLSpanElement;
  private readonly seedPill: HTMLSpanElement;
  private readonly camBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly crosshairEl: HTMLDivElement;
  private readonly lockHintEl: HTMLDivElement;
  private readonly bleedBottom: HTMLDivElement;
  private readonly bleedLeft: HTMLDivElement;
  private readonly bleedRight: HTMLDivElement;
  private readonly rearArrow: HTMLDivElement;
  private readonly bossPanel: HTMLDivElement;
  private readonly bossNameEl: HTMLSpanElement;
  private readonly bossPhaseEl: HTMLSpanElement;
  private readonly bossFill: HTMLDivElement;
  private readonly bossHpText: HTMLSpanElement;
  private readonly tpBarWrap: HTMLDivElement;
  private readonly tpFill: HTMLDivElement;
  private readonly tpText: HTMLSpanElement;
  private readonly compassEl: HTMLDivElement;
  private readonly compassArrow: HTMLSpanElement;
  private readonly compassLabel: HTMLSpanElement;
  private readonly downedPills: HTMLDivElement[] = [];
  private readonly downedBanner: HTMLDivElement;
  private readonly downedBannerText: HTMLSpanElement;
  private readonly downedBannerFill: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly toastWrap: HTMLDivElement;
  private readonly coopLevelStrip: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly fireSkillBtn: HTMLButtonElement;
  private readonly fireSkillKey: HTMLSpanElement;
  private readonly fireSkillIcon: HTMLSpanElement;
  private readonly fireSkillName: HTMLSpanElement;
  private readonly megaSkillTile: HTMLDivElement;
  private readonly megaSkillIcon: HTMLSpanElement;
  private readonly megaCdFill: HTMLDivElement;
  private readonly megaCdText: HTMLSpanElement;
  private readonly dashCdFill: HTMLDivElement;
  private readonly dashCdText: HTMLSpanElement;
  private readonly itemsBar: HTMLDivElement;
  private readonly levelModal: HTMLDivElement;
  private readonly levelCardsEl: HTMLDivElement;
  private readonly pauseModal: HTMLDivElement;
  private readonly pauseTitle: HTMLHeadingElement;
  private readonly pauseLiveBadge: HTMLSpanElement;
  private readonly pauseSameBtn: HTMLButtonElement;
  private readonly pauseNewBtn: HTMLButtonElement;
  private readonly pauseMenuBtn: HTMLButtonElement;
  private readonly pauseLeaveBtn: HTMLButtonElement;
  private readonly stageModal: HTMLDivElement;
  private readonly stageTitle: HTMLHeadingElement;
  private readonly stageSubtitle: HTMLParagraphElement;
  private readonly stageNextBtn: HTMLButtonElement;
  private readonly stageLobbyBtn: HTMLButtonElement;
  private readonly stageWaitEl: HTMLDivElement;
  private readonly stageMenuBtn: HTMLButtonElement;
  private readonly stageLeaveBtn: HTMLButtonElement;
  private readonly endModal: HTMLDivElement;
  private readonly endTitle: HTMLHeadingElement;
  private readonly endSubtitle: HTMLParagraphElement;
  private readonly endStats: HTMLDivElement;
  private readonly endItems: HTMLDivElement;
  private readonly endLoopBtn: HTMLButtonElement;
  private readonly endNewBtn: HTMLButtonElement;
  private readonly endSameBtn: HTMLButtonElement;
  private readonly endLobbyBtn: HTMLButtonElement;
  private readonly endWaitEl: HTMLDivElement;
  private readonly endMenuBtn: HTMLButtonElement;
  private readonly endLeaveBtn: HTMLButtonElement;

  private lastLevelSignature = "";
  private lastCoopLevelSignature = "";
  private lastItemsSignature = "";
  private lastCharacterId: CharacterId | "" = "";
  private lastEndSignature = "";

  constructor(root: HTMLElement, cb: HudCallbacks) {
    this.root = root;
    this.cb = cb;

    // 1. Active HUD layer
    this.hudLayer = document.createElement("div");
    this.hudLayer.className = "ph-hud";
    this.hudLayer.style.display = "none";
    this.hudLayer.innerHTML = `
      <div class="ph-top-left">
        <div class="ph-stage-row">
          <div class="ph-stage-pill" id="ph-stage-pill">Etapa 1/3 · Piața de Aur</div>
          <div class="ph-biome-pill" id="ph-biome-pill">🏛 Piața Centrală</div>
        </div>
        <div class="ph-diff-pill" id="ph-diff">
          <span class="ph-clock" id="ph-clock">00:00</span>
          <span class="ph-diff-label">UȘOR</span>
        </div>
        <div class="ph-xp-box">
          <span class="ph-lv" id="ph-lv">Lv 1</span>
          <div class="ph-xp-track"><div class="ph-xp-fill" id="ph-xp-fill"></div></div>
        </div>
        <div class="ph-counters">
          <span class="ph-counter">💰 <b id="ph-gold">0</b></span>
          <span class="ph-counter">☠ <b id="ph-kills">0</b></span>
        </div>
      </div>

      <div class="ph-top-center">
        <div class="ph-boss-panel" id="ph-boss-panel" style="display:none">
          <div class="ph-boss-head">
            <span class="ph-boss-title"><span id="ph-boss-name">CARUL DE REPORTAJ</span><span class="ph-boss-phase" id="ph-boss-phase" style="display:none">FAZA 2</span></span>
            <span id="ph-boss-hp">1200 / 1200</span>
          </div>
          <div class="ph-boss-track"><div class="ph-boss-fill" id="ph-boss-fill"></div></div>
        </div>
        <div class="ph-tp-bar" id="ph-tp-bar" style="display:none">
          <div class="ph-tp-head"><span>TELEPORTER</span><span id="ph-tp-text">0%</span></div>
          <div class="ph-tp-track"><div class="ph-tp-fill" id="ph-tp-fill"></div></div>
        </div>
      </div>

      <div class="ph-top-right">
        <button type="button" class="ph-cam-btn" id="ph-cam-btn" title="Schimbă camera (V)">🎥 Izometric (V)</button>
        <span class="ph-seed-pill" id="ph-seed-pill"></span>
        <button type="button" class="ph-icon-btn" id="ph-mute-btn" title="Sunet (M)">🔊</button>
        <button type="button" class="ph-cam-btn" id="ph-pause-btn" title="Pauză (Esc)">⏸ Pauză (Esc)</button>
      </div>

      <div class="ph-bleed ph-bleed--bottom" id="ph-bleed-bottom"></div>
      <div class="ph-bleed ph-bleed--left" id="ph-bleed-left"></div>
      <div class="ph-bleed ph-bleed--right" id="ph-bleed-right"></div>
      <div class="ph-rear-arrow" id="ph-rear-arrow">▼ INAMIC ÎN SPATE ▼</div>

      <div class="ph-crosshair" id="ph-crosshair" style="display:none">
        <span class="ph-crosshair-dot"></span>
      </div>
      <div class="ph-lock-hint" id="ph-lock-hint" style="display:none">Click pe ecran pentru control cameră 3rd-Person · <b>V</b> revine la Izometric</div>

      <div class="ph-compass" id="ph-compass" style="display:none">
        <span class="ph-compass-arrow" id="ph-compass-arrow">➤</span>
        <span class="ph-compass-label" id="ph-compass-label">Teleporter · 80m</span>
      </div>

      <div class="ph-toast-wrap" id="ph-toasts"></div>
      <div class="ph-downed-banner" id="ph-downed-banner" style="display:none">
        <span id="ph-downed-banner-txt">Ai căzut! Așteaptă un coechipier 3 s lângă tine (0%)</span>
        <div class="ph-downed-track"><div class="ph-downed-fill" id="ph-downed-fill"></div></div>
      </div>
      <div class="ph-prompt" id="ph-prompt" style="display:none"></div>

      <div class="ph-bottom">
        <div class="ph-coop-strip" id="ph-coop-strip" style="display:none"></div>
        <div class="ph-items-bar" id="ph-items-bar"></div>
        <div class="ph-bottom-row">
          <div class="ph-hp-wrap">
            <div class="ph-hp-track"><div class="ph-hp-fill" id="ph-hp-fill"></div></div>
            <span class="ph-hp-text" id="ph-hp-text">100 / 100</span>
          </div>
          <div class="ph-skills">
            <button type="button" class="ph-skill ph-skill--btn ph-skill--auto" id="ph-fire-btn" title="Comută Auto-Foc (Q)">
              <span class="ph-skill-key" id="ph-fire-key">AUTO · Q</span>
              <span class="ph-skill-icon" id="ph-fire-icon">🦴</span>
              <span class="ph-skill-name" id="ph-fire-name">Auto-Foc</span>
            </button>
            <div class="ph-skill" id="ph-mega-tile" title="Megafonul (RMB / E)">
              <div class="ph-skill-cd" id="ph-mega-cd"></div>
              <span class="ph-skill-key">RMB</span>
              <span class="ph-skill-icon" id="ph-mega-icon">📢</span>
              <span class="ph-skill-name" id="ph-mega-txt">Megafon</span>
            </div>
            <div class="ph-skill" id="ph-dash-tile" title="Dodge Roll (Shift / Space)">
              <div class="ph-skill-cd" id="ph-dash-cd"></div>
              <span class="ph-skill-key">SHIFT</span>
              <span class="ph-skill-icon">🤸</span>
              <span class="ph-skill-name" id="ph-dash-txt">Dodge</span>
            </div>
          </div>
        </div>
      </div>
    `;
    this.root.appendChild(this.hudLayer);

    this.stagePill = this.hudLayer.querySelector("#ph-stage-pill") as HTMLDivElement;
    this.biomePill = this.hudLayer.querySelector("#ph-biome-pill") as HTMLDivElement;
    this.diffBadge = this.hudLayer.querySelector("#ph-diff") as HTMLDivElement;
    this.clockEl = this.hudLayer.querySelector("#ph-clock") as HTMLSpanElement;
    this.levelEl = this.hudLayer.querySelector("#ph-lv") as HTMLSpanElement;
    this.xpFill = this.hudLayer.querySelector("#ph-xp-fill") as HTMLDivElement;
    this.goldEl = this.hudLayer.querySelector("#ph-gold") as HTMLSpanElement;
    this.killsEl = this.hudLayer.querySelector("#ph-kills") as HTMLSpanElement;
    this.seedPill = this.hudLayer.querySelector("#ph-seed-pill") as HTMLSpanElement;
    this.camBtn = this.hudLayer.querySelector("#ph-cam-btn") as HTMLButtonElement;
    this.muteBtn = this.hudLayer.querySelector("#ph-mute-btn") as HTMLButtonElement;
    this.pauseBtn = this.hudLayer.querySelector("#ph-pause-btn") as HTMLButtonElement;
    this.crosshairEl = this.hudLayer.querySelector("#ph-crosshair") as HTMLDivElement;
    this.lockHintEl = this.hudLayer.querySelector("#ph-lock-hint") as HTMLDivElement;
    this.bleedBottom = this.hudLayer.querySelector("#ph-bleed-bottom") as HTMLDivElement;
    this.bleedLeft = this.hudLayer.querySelector("#ph-bleed-left") as HTMLDivElement;
    this.bleedRight = this.hudLayer.querySelector("#ph-bleed-right") as HTMLDivElement;
    this.rearArrow = this.hudLayer.querySelector("#ph-rear-arrow") as HTMLDivElement;
    this.bossPanel = this.hudLayer.querySelector("#ph-boss-panel") as HTMLDivElement;
    this.bossNameEl = this.hudLayer.querySelector("#ph-boss-name") as HTMLSpanElement;
    this.bossPhaseEl = this.hudLayer.querySelector("#ph-boss-phase") as HTMLSpanElement;
    this.bossFill = this.hudLayer.querySelector("#ph-boss-fill") as HTMLDivElement;
    this.bossHpText = this.hudLayer.querySelector("#ph-boss-hp") as HTMLSpanElement;
    this.tpBarWrap = this.hudLayer.querySelector("#ph-tp-bar") as HTMLDivElement;
    this.tpFill = this.hudLayer.querySelector("#ph-tp-fill") as HTMLDivElement;
    this.tpText = this.hudLayer.querySelector("#ph-tp-text") as HTMLSpanElement;
    this.compassEl = this.hudLayer.querySelector("#ph-compass") as HTMLDivElement;
    this.compassArrow = this.hudLayer.querySelector("#ph-compass-arrow") as HTMLSpanElement;
    this.compassLabel = this.hudLayer.querySelector("#ph-compass-label") as HTMLSpanElement;
    this.promptEl = this.hudLayer.querySelector("#ph-prompt") as HTMLDivElement;
    this.toastWrap = this.hudLayer.querySelector("#ph-toasts") as HTMLDivElement;
    this.downedBanner = this.hudLayer.querySelector("#ph-downed-banner") as HTMLDivElement;
    this.downedBannerText = this.hudLayer.querySelector("#ph-downed-banner-txt") as HTMLSpanElement;
    this.downedBannerFill = this.hudLayer.querySelector("#ph-downed-fill") as HTMLDivElement;
    this.coopLevelStrip = this.hudLayer.querySelector("#ph-coop-strip") as HTMLDivElement;

    for (let i = 0; i < 3; i++) {
      const pill = document.createElement("div");
      pill.className = "ph-downed-pill";
      pill.style.display = "none";
      this.hudLayer.appendChild(pill);
      this.downedPills.push(pill);
    }
    this.hpFill = this.hudLayer.querySelector("#ph-hp-fill") as HTMLDivElement;
    this.hpText = this.hudLayer.querySelector("#ph-hp-text") as HTMLSpanElement;
    this.fireSkillBtn = this.hudLayer.querySelector("#ph-fire-btn") as HTMLButtonElement;
    this.fireSkillKey = this.hudLayer.querySelector("#ph-fire-key") as HTMLSpanElement;
    this.fireSkillIcon = this.hudLayer.querySelector("#ph-fire-icon") as HTMLSpanElement;
    this.fireSkillName = this.hudLayer.querySelector("#ph-fire-name") as HTMLSpanElement;
    this.megaSkillTile = this.hudLayer.querySelector("#ph-mega-tile") as HTMLDivElement;
    this.megaSkillIcon = this.hudLayer.querySelector("#ph-mega-icon") as HTMLSpanElement;
    this.megaCdFill = this.hudLayer.querySelector("#ph-mega-cd") as HTMLDivElement;
    this.megaCdText = this.hudLayer.querySelector("#ph-mega-txt") as HTMLSpanElement;
    this.dashCdFill = this.hudLayer.querySelector("#ph-dash-cd") as HTMLDivElement;
    this.dashCdText = this.hudLayer.querySelector("#ph-dash-txt") as HTMLSpanElement;
    this.itemsBar = this.hudLayer.querySelector("#ph-items-bar") as HTMLDivElement;

    this.camBtn.addEventListener("click", () => this.cb.onToggleCamera());
    this.muteBtn.addEventListener("click", () => this.cb.onToggleMute());
    this.fireSkillBtn.addEventListener("click", () => this.cb.onToggleAutoFire());
    this.pauseBtn.addEventListener("click", () => {
      this.cb.onTogglePause();
    });

    // 3. Level-up 3-card modal
    this.levelModal = document.createElement("div");
    this.levelModal.className = "ph-overlay ph-modal";
    this.levelModal.style.display = "none";
    this.levelModal.innerHTML = `
      <div class="ph-modal-box ph-level-box">
        <div class="ph-eyebrow">NIVEL NOU ATINS</div>
        <h2 class="ph-modal-title">ALEGE UN UPGRADE</h2>
        <div class="ph-cards" id="ph-level-cards"></div>
        <p class="ph-modal-hint">Apasă <b>1</b>, <b>2</b>, <b>3</b> sau fă click pe un card.</p>
      </div>
    `;
    this.root.appendChild(this.levelModal);
    this.levelCardsEl = this.levelModal.querySelector("#ph-level-cards") as HTMLDivElement;

    // 3. Pause modal (frozen in Solo; live non-pausing overlay in Co-op)
    this.pauseModal = document.createElement("div");
    this.pauseModal.className = "ph-overlay ph-modal";
    this.pauseModal.style.display = "none";
    this.pauseModal.innerHTML = `
      <div class="ph-modal-box ph-pause-box">
        <span class="ph-live-badge" id="ph-pause-live" style="display:none">● JOCUL CONTINUĂ</span>
        <h2 class="ph-modal-title" id="ph-pause-title">PAUZĂ</h2>
        <div class="ph-modal-actions ph-pause-actions">
          <button type="button" class="ph-btn ph-btn--primary" id="ph-resume-btn">Continuă (Esc)</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-pause-codex">📖 Iteme</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-pause-settings">⚙ Setări</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-pause-fullscreen"></button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-pause-same">Reîncearcă același seed</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-pause-new">Partidă nouă</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-pause-menu">Meniu principal</button>
          <button type="button" class="ph-btn ph-btn--ghost ph-btn--danger" id="ph-pause-leave" style="display:none">Părăsește camera</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.pauseModal);
    this.pauseTitle = this.pauseModal.querySelector("#ph-pause-title") as HTMLHeadingElement;
    this.pauseLiveBadge = this.pauseModal.querySelector("#ph-pause-live") as HTMLSpanElement;
    this.pauseSameBtn = this.pauseModal.querySelector("#ph-pause-same") as HTMLButtonElement;
    this.pauseNewBtn = this.pauseModal.querySelector("#ph-pause-new") as HTMLButtonElement;
    this.pauseMenuBtn = this.pauseModal.querySelector("#ph-pause-menu") as HTMLButtonElement;
    this.pauseLeaveBtn = this.pauseModal.querySelector("#ph-pause-leave") as HTMLButtonElement;
    (this.pauseModal.querySelector("#ph-resume-btn") as HTMLButtonElement).addEventListener("click", () => this.cb.onResume());
    (this.pauseModal.querySelector("#ph-pause-codex") as HTMLButtonElement).addEventListener("click", () => this.cb.onOpenCodex());
    (this.pauseModal.querySelector("#ph-pause-settings") as HTMLButtonElement).addEventListener("click", () => this.cb.onOpenSettings());
    bindFullscreenButton(this.pauseModal.querySelector("#ph-pause-fullscreen") as HTMLButtonElement);
    this.pauseSameBtn.addEventListener("click", () => this.cb.onRestartSameSeed());
    this.pauseNewBtn.addEventListener("click", () => this.cb.onNewRun());
    this.pauseMenuBtn.addEventListener("click", () => this.cb.onMenu());
    this.pauseLeaveBtn.addEventListener("click", () => this.cb.onLeaveRoom());

    // 4b. Stage Clear modal
    this.stageModal = document.createElement("div");
    this.stageModal.className = "ph-overlay ph-modal";
    this.stageModal.style.display = "none";
    this.stageModal.innerHTML = `
      <div class="ph-modal-box">
        <div class="ph-eyebrow">TELEPORTER ÎNCĂRCAT · 100%</div>
        <h2 class="ph-modal-title" id="ph-stage-title">ETAPA 1 COMPLETĂ!</h2>
        <p class="ph-subtitle" id="ph-stage-sub">Îți păstrezi tot build-ul, primești HP complet, +40 aur și un upgrade bonus.</p>
        <div class="ph-wait-pill" id="ph-stage-wait" style="display:none">Așteaptă decizia host-ului…</div>
        <div class="ph-modal-actions">
          <button type="button" class="ph-btn ph-btn--primary" id="ph-stage-next">Treci la Etapa 2</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-stage-lobby" style="display:none">Înapoi în lobby</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-stage-menu">Meniu principal</button>
          <button type="button" class="ph-btn ph-btn--ghost ph-btn--danger" id="ph-stage-leave" style="display:none">Părăsește camera</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.stageModal);
    this.stageTitle = this.stageModal.querySelector("#ph-stage-title") as HTMLHeadingElement;
    this.stageSubtitle = this.stageModal.querySelector("#ph-stage-sub") as HTMLParagraphElement;
    this.stageNextBtn = this.stageModal.querySelector("#ph-stage-next") as HTMLButtonElement;
    this.stageLobbyBtn = this.stageModal.querySelector("#ph-stage-lobby") as HTMLButtonElement;
    this.stageWaitEl = this.stageModal.querySelector("#ph-stage-wait") as HTMLDivElement;
    this.stageMenuBtn = this.stageModal.querySelector("#ph-stage-menu") as HTMLButtonElement;
    this.stageLeaveBtn = this.stageModal.querySelector("#ph-stage-leave") as HTMLButtonElement;
    this.stageNextBtn.addEventListener("click", () => this.cb.onAdvanceStage());
    this.stageLobbyBtn.addEventListener("click", () => this.cb.onReturnLobby());
    this.stageMenuBtn.addEventListener("click", () => this.cb.onMenu());
    this.stageLeaveBtn.addEventListener("click", () => this.cb.onLeaveRoom());

    // 5. Victory / Defeat modal
    this.endModal = document.createElement("div");
    this.endModal.className = "ph-overlay ph-modal";
    this.endModal.style.display = "none";
    this.endModal.innerHTML = `
      <div class="ph-modal-box ph-end-box">
        <h2 class="ph-modal-title" id="ph-end-title">VICTORIE!</h2>
        <p class="ph-subtitle" id="ph-end-sub"></p>
        <div class="ph-end-stats" id="ph-end-stats"></div>
        <div class="ph-end-items" id="ph-end-items"></div>
        <div class="ph-wait-pill" id="ph-end-wait" style="display:none">Așteaptă decizia host-ului…</div>
        <div class="ph-modal-actions">
          <button type="button" class="ph-btn ph-btn--primary" id="ph-end-loop" style="display:none">Loop Infinit (Etapa 4)</button>
          <button type="button" class="ph-btn ph-btn--primary" id="ph-end-new">Partidă nouă</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-end-same">Reîncearcă același seed</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-end-lobby" style="display:none">Înapoi în lobby</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-end-menu">Meniu principal</button>
          <button type="button" class="ph-btn ph-btn--ghost ph-btn--danger" id="ph-end-leave" style="display:none">Părăsește camera</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.endModal);
    this.endTitle = this.endModal.querySelector("#ph-end-title") as HTMLHeadingElement;
    this.endSubtitle = this.endModal.querySelector("#ph-end-sub") as HTMLParagraphElement;
    this.endStats = this.endModal.querySelector("#ph-end-stats") as HTMLDivElement;
    this.endItems = this.endModal.querySelector("#ph-end-items") as HTMLDivElement;
    this.endLoopBtn = this.endModal.querySelector("#ph-end-loop") as HTMLButtonElement;
    this.endNewBtn = this.endModal.querySelector("#ph-end-new") as HTMLButtonElement;
    this.endSameBtn = this.endModal.querySelector("#ph-end-same") as HTMLButtonElement;
    this.endLobbyBtn = this.endModal.querySelector("#ph-end-lobby") as HTMLButtonElement;
    this.endWaitEl = this.endModal.querySelector("#ph-end-wait") as HTMLDivElement;
    this.endMenuBtn = this.endModal.querySelector("#ph-end-menu") as HTMLButtonElement;
    this.endLeaveBtn = this.endModal.querySelector("#ph-end-leave") as HTMLButtonElement;
    this.endLoopBtn.addEventListener("click", () => this.cb.onAdvanceStage());
    this.endNewBtn.addEventListener("click", () => this.cb.onNewRun());
    this.endSameBtn.addEventListener("click", () => this.cb.onRestartSameSeed());
    this.endLobbyBtn.addEventListener("click", () => this.cb.onReturnLobby());
    this.endMenuBtn.addEventListener("click", () => this.cb.onMenu());
    this.endLeaveBtn.addEventListener("click", () => this.cb.onLeaveRoom());
  }

  setMode(mode: "menu" | "game"): void {
    this.hudLayer.style.display = mode === "game" ? "block" : "none";
    this.lastLevelSignature = "";
    this.lastCoopLevelSignature = "";
    this.lastItemsSignature = "";
    this.lastCharacterId = "";
    this.lastEndSignature = "";
    if (mode === "menu") {
      this.levelModal.style.display = "none";
      this.pauseModal.style.display = "none";
      this.stageModal.style.display = "none";
      this.endModal.style.display = "none";
      this.coopLevelStrip.style.display = "none";
      this.downedBanner.style.display = "none";
      for (const pill of this.downedPills) pill.style.display = "none";
    }
  }

  private lastAudioSig = "";

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? "🔇" : "🔊";
  }

  setAudioStatus(status: {
    state: string;
    muted: boolean;
    playedCount: number;
    currentTime: number;
    shout: string;
    lastSound: string | null;
    lastError: string | null;
  }): void {
    const sig = `${status.state}|${status.muted}|${status.playedCount}|${status.shout}|${status.lastError ?? ""}`;
    if (sig === this.lastAudioSig) return;
    this.lastAudioSig = sig;
    this.muteBtn.dataset.audioState = status.state;
    this.muteBtn.dataset.audioPlayed = String(status.playedCount);
    this.muteBtn.dataset.audioTime = String(status.currentTime);
    this.muteBtn.dataset.shoutState = status.shout;
    if (status.lastSound) this.muteBtn.dataset.lastSound = status.lastSound;
    if (status.lastError) this.muteBtn.dataset.audioError = status.lastError;
    else delete this.muteBtn.dataset.audioError;
    const label = status.muted ? "oprit" : status.state === "running" ? "activ" : status.state;
    this.muteBtn.title = `Sunet (M) — ${label}`;
  }

  setAutoFire(enabled: boolean): void {
    this.fireSkillBtn.classList.toggle("ph-skill--auto", enabled);
    this.fireSkillKey.textContent = enabled ? "AUTO · Q" : "LMB · Q";
    this.fireSkillName.textContent = enabled ? "Auto-Foc" : "Manual";
  }

  setThreatBleed(bleed: ThreatBleed): void {
    this.bleedBottom.style.opacity = bleed.bottom.toFixed(2);
    this.bleedLeft.style.opacity = bleed.bottomLeft.toFixed(2);
    this.bleedRight.style.opacity = bleed.bottomRight.toFixed(2);
    this.rearArrow.style.opacity = bleed.bottom > 0.42 ? Math.min(1, (bleed.bottom - 0.3) * 1.4).toFixed(2) : "0";
  }

  setCameraMode(mode: "iso" | "tps", locked: boolean, targetLocked: boolean): void {
    this.camBtn.textContent = mode === "tps" ? "🎯 3rd-Person (V)" : "🎥 Izometric (V)";
    this.camBtn.classList.toggle("ph-cam-btn--tps", mode === "tps");
    this.crosshairEl.style.display = mode === "tps" ? "flex" : "none";
    this.crosshairEl.classList.toggle("ph-crosshair--locked", targetLocked);
    this.lockHintEl.style.display = mode === "tps" && !locked ? "block" : "none";
  }

  pushToast(message: string, accent = "#ffd166"): void {
    const el = document.createElement("div");
    el.className = "ph-toast";
    el.style.borderColor = accent;
    el.textContent = message;
    this.toastWrap.appendChild(el);
    while (this.toastWrap.children.length > 4) {
      this.toastWrap.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      el.classList.add("ph-toast--out");
      window.setTimeout(() => el.remove(), 350);
    }, 3200);
  }

  update(
    state: RunState,
    localPlayerId: string,
    compass: CompassInfo,
    interactPrompt: string | null,
    session: HudSessionView,
  ): void {
    const p = state.players[localPlayerId];
    if (!p) return;

    this.pauseBtn.textContent = session.mode === "coop" ? "☰ Meniu (Esc)" : "⏸ Pauză (Esc)";

    const diff = getDifficultyTier(state.elapsed);
    const stageCfg = getStageConfig(state.stage);
    const charDef = CHARACTERS[p.characterId];
    this.stagePill.textContent =
      state.stage > 3 ? `Etapa ${state.stage} · LOOP · ${stageCfg.name}` : `Etapa ${state.stage}/3 · ${stageCfg.name}`;
    this.biomePill.textContent = BIOME_LABELS[sampleBiomeAtWorld(state.seed, p.x, p.z)];
    this.clockEl.textContent = formatClock(state.elapsed);
    const labelSpan = this.diffBadge.querySelector(".ph-diff-label") as HTMLSpanElement;
    labelSpan.textContent = diff.label;
    labelSpan.style.color = diff.color;

    this.levelEl.textContent = `Lv ${state.teamLevel}`;
    const xpPct = Math.min(100, (state.teamXp / Math.max(1, state.xpToNext)) * 100);
    this.xpFill.style.width = `${xpPct.toFixed(1)}%`;
    this.goldEl.textContent = String(p.gold);
    this.killsEl.textContent = String(state.totalKills);
    this.seedPill.textContent = `Seed: ${state.seedLabel}`;

    // HP & skill cooldowns
    const stats = computePlayerStats(p.items, state.teamLevel, p.characterId);
    if (this.lastCharacterId !== p.characterId) {
      this.lastCharacterId = p.characterId;
      this.fireSkillIcon.textContent = charDef.primary.icon;
      this.fireSkillBtn.title = `${charDef.primary.name} — Comută Auto-Foc (Q)`;
      this.megaSkillIcon.textContent = charDef.special.icon;
      this.megaSkillTile.title = `${charDef.special.name} (RMB / E)`;
    }
    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;

    const megaPct = Math.min(100, (p.megaphoneCooldown / Math.max(0.1, stats.specialCooldown)) * 100);
    this.megaCdFill.style.height = `${megaPct.toFixed(1)}%`;
    this.megaCdText.textContent = p.megaphoneCooldown > 0.05 ? `${p.megaphoneCooldown.toFixed(1)}s` : charDef.special.shortLabel;

    const dashPct = Math.min(100, (p.dashCooldown / Math.max(0.1, stats.dashCooldown)) * 100);
    this.dashCdFill.style.height = `${dashPct.toFixed(1)}%`;
    this.dashCdText.textContent = p.dashCooldown > 0.05 ? `${p.dashCooldown.toFixed(1)}s` : "Dodge";

    // Boss HP & Teleporter charge
    const boss = state.teleporter.bossId !== null ? state.enemies.find((e) => e.id === state.teleporter.bossId) : undefined;
    if (boss && boss.hp > 0) {
      this.bossPanel.style.display = "block";
      this.bossNameEl.textContent = ENEMY_ARCHETYPES[boss.kind].name.toUpperCase();
      this.bossPhaseEl.style.display = boss.bossPhase === 2 ? "inline-block" : "none";
      this.bossFill.style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100).toFixed(1)}%`;
      this.bossHpText.textContent = `${Math.ceil(boss.hp)} / ${boss.maxHp}`;
    } else {
      this.bossPanel.style.display = "none";
    }

    if (state.teleporter.activated) {
      this.tpBarWrap.style.display = "block";
      const pct = Math.round(state.teleporter.charge * 100);
      this.tpFill.style.width = `${pct}%`;
      this.tpText.textContent = state.teleporter.bossDefeated ? `${pct}% · Boss învins!` : `${pct}%`;
    } else {
      this.tpBarWrap.style.display = "none";
    }

    // Teleporter edge compass
    if (compass.visible && state.phase === "playing") {
      this.compassEl.style.display = "flex";
      this.compassEl.style.left = `${Math.round(compass.screenX)}px`;
      this.compassEl.style.top = `${Math.round(compass.screenY)}px`;
      this.compassArrow.style.transform = `rotate(${compass.angleRad.toFixed(2)}rad)`;
      this.compassLabel.textContent = compass.activated
        ? `Dom · ${Math.round(compass.distanceMeters)}m`
        : `Teleporter · ${Math.round(compass.distanceMeters)}m`;
    } else {
      this.compassEl.style.display = "none";
    }

    // Contextual [F] prompt
    if (interactPrompt && state.phase === "playing") {
      this.promptEl.style.display = "block";
      this.promptEl.textContent = interactPrompt;
    } else {
      this.promptEl.style.display = "none";
    }

    // Owned item strip grouped into Arme (X/4), Pasive (X/4), and Duo
    const ownedEntries = (Object.entries(p.items) as [ItemId, number][]).filter(([, n]) => n > 0);
    const weapons = ownedEntries.filter(([id]) => ITEM_MAP[id].category === "weapon");
    const passives = ownedEntries.filter(([id]) => ITEM_MAP[id].category === "passive");
    const itemSig = `${ownedEntries.map(([k, n]) => `${k}:${n}`).join(",")}|${p.synergies.join(",")}`;
    if (itemSig !== this.lastItemsSignature) {
      this.lastItemsSignature = itemSig;
      this.itemsBar.innerHTML = "";
      const renderGroup = (label: string, entries: [ItemId, number][]) => {
        const grp = document.createElement("div");
        grp.className = "ph-slot-group";
        const lbl = document.createElement("span");
        lbl.className = "ph-slot-label";
        lbl.textContent = label;
        grp.appendChild(lbl);
        for (const [id, lv] of entries) {
          const def = ITEM_MAP[id];
          const isMax = lv >= MAX_ITEM_LEVEL;
          const desc = describeLevel(id, lv);
          const chip = document.createElement("div");
          chip.className = `ph-item-chip${isMax ? " ph-item-chip--max" : ""}`;
          chip.style.borderColor = isMax ? "#ffd700" : def.accent;
          chip.title = `${def.name} (Lv ${lv}/${MAX_ITEM_LEVEL}): ${desc.summary}`;
          chip.innerHTML = `<span>${def.icon}</span><span class="ph-item-cnt">${isMax ? "MAX" : `Lv ${lv}`}</span>`;
          grp.appendChild(chip);
        }
        this.itemsBar.appendChild(grp);
      };
      renderGroup(`Arme ${weapons.length}/${MAX_WEAPON_SLOTS}`, weapons);
      renderGroup(`Pasive ${passives.length}/${MAX_PASSIVE_SLOTS}`, passives);
      if (p.synergies.length > 0) {
        const grp = document.createElement("div");
        grp.className = "ph-slot-group";
        const lbl = document.createElement("span");
        lbl.className = "ph-slot-label ph-slot-label--duo";
        lbl.textContent = "Duo";
        grp.appendChild(lbl);
        for (const sid of p.synergies) {
          const syn = SYNERGY_MAP[sid];
          const chip = document.createElement("div");
          chip.className = "ph-item-chip ph-item-chip--duo";
          chip.style.borderColor = syn.accent;
          chip.title = `DUO · ${syn.name}: ${syn.description}`;
          chip.innerHTML = `<span>${syn.icon}</span><span class="ph-item-cnt">DUO</span>`;
          grp.appendChild(chip);
        }
        this.itemsBar.appendChild(grp);
      }
    }

    // Downed-ally off-screen indicators (up to 3, rendered strictly via textContent)
    for (let i = 0; i < this.downedPills.length; i++) {
      const pill = this.downedPills[i]!;
      const ally = state.phase === "playing" ? session.downedAllies[i] : undefined;
      if (ally) {
        pill.style.display = "flex";
        pill.style.left = `${Math.round(ally.screenX)}px`;
        pill.style.top = `${Math.round(ally.screenY)}px`;
        pill.style.borderColor = ally.accentColor;
        pill.textContent = `⚠️ ${ally.name} · ${Math.round(ally.distanceMeters)}m`;
      } else {
        pill.style.display = "none";
      }
    }

    // Local player downed banner in Co-op
    if (session.mode === "coop" && state.phase === "playing" && p.status === "downed") {
      const pct = Math.max(0, Math.min(100, Math.round((p.reviveProgress / REVIVE_DURATION) * 100)));
      this.downedBanner.style.display = "flex";
      this.downedBannerText.textContent = `Ai căzut! Așteaptă un coechipier 3 s lângă tine (${pct}%)`;
      this.downedBannerFill.style.width = `${pct}%`;
    } else {
      this.downedBanner.style.display = "none";
    }

    // Level-up modal (Solo blocking) vs bottom strip (Co-op non-blocking)
    const pending = p.pendingLevelUps[0];
    const choiceKey = (c: UpgradeChoice) =>
      c.kind === "item" ? `i:${c.itemId}:${p.items[c.itemId] ?? 0}` : c.kind === "synergy" ? `s:${c.synergyId}` : "r";
    const pendingSig =
      pending && pending.length > 0
        ? `${state.stage}:${state.teamLevel}:${p.pendingLevelUps.length}:${pending.map(choiceKey).join(",")}`
        : "";

    if (session.mode === "coop" && state.phase === "playing" && pending && pending.length > 0) {
      this.coopLevelStrip.style.display = "flex";
      if (pendingSig !== this.lastCoopLevelSignature) {
        this.lastCoopLevelSignature = pendingSig;
        this.coopLevelStrip.textContent = "";
        pending.forEach((choice, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `ph-coop-card${choice.kind === "synergy" ? " ph-coop-card--duo" : ""}`;
          const keyEl = document.createElement("span");
          keyEl.className = "ph-coop-key";
          keyEl.textContent = String(idx + 1);
          const body = document.createElement("div");
          body.className = "ph-coop-body";
          const title = document.createElement("div");
          title.className = "ph-coop-title";
          const sub = document.createElement("div");
          sub.className = "ph-coop-sub";
          if (choice.kind === "item") {
            const def = ITEM_MAP[choice.itemId];
            const cur = p.items[choice.itemId] ?? 0;
            const nextLv = Math.min(MAX_ITEM_LEVEL, cur + 1);
            btn.style.setProperty("--card-accent", def.accent);
            title.textContent = `${def.icon} ${def.name}`;
            sub.textContent = `${cur === 0 ? "NOU" : `Lv ${cur}→${nextLv}`} · ${describeLevel(choice.itemId, nextLv).summary}`;
          } else if (choice.kind === "synergy") {
            const syn = SYNERGY_MAP[choice.synergyId];
            btn.style.setProperty("--card-accent", syn.accent);
            title.textContent = `${syn.icon} ${syn.name}`;
            sub.textContent = "DUO · Sinergie nouă";
          } else {
            btn.style.setProperty("--card-accent", "#ffd166");
            title.textContent = "💰 Fond de Rezervă";
            sub.textContent = "+40 HP, +5 max HP, +35 aur";
          }
          body.append(title, sub);
          btn.append(keyEl, body);
          btn.addEventListener("click", () => this.cb.onPickCard(idx as 0 | 1 | 2));
          this.coopLevelStrip.appendChild(btn);
        });
        if (p.pendingLevelUps.length > 1) {
          const q = document.createElement("span");
          q.className = "ph-coop-queue";
          q.textContent = `+${p.pendingLevelUps.length - 1}`;
          this.coopLevelStrip.appendChild(q);
        }
      }
    } else {
      this.coopLevelStrip.style.display = "none";
      this.lastCoopLevelSignature = "";
    }

    if (session.mode === "solo" && state.phase === "levelup" && pending && pending.length > 0) {
      this.levelModal.style.display = "flex";
      const sig = pendingSig;
      if (sig !== this.lastLevelSignature) {
        this.lastLevelSignature = sig;
        this.levelCardsEl.innerHTML = "";
        pending.forEach((choice, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          if (choice.kind === "item") {
            const def = ITEM_MAP[choice.itemId];
            const cur = p.items[choice.itemId] ?? 0;
            const nextLv = Math.min(MAX_ITEM_LEVEL, cur + 1);
            const info = describeLevel(choice.itemId, nextLv);
            btn.className = "ph-card";
            btn.style.setProperty("--card-accent", def.accent);
            btn.innerHTML = `
              <span class="ph-card-key">${idx + 1}</span>
              <span class="ph-card-cat">${def.tag}</span>
              <div class="ph-card-icon">${def.icon}</div>
              <h3 class="ph-card-title">${def.name}</h3>
              <p class="ph-card-desc">${info.summary}</p>
              ${info.milestone ? `<span class="ph-card-milestone">${info.milestone}</span>` : ""}
              <span class="ph-card-stack">${cur === 0 ? "NOU · Lv 1" : `Lv ${cur} → Lv ${nextLv}${nextLv === MAX_ITEM_LEVEL ? " · MAX" : ""}`}</span>
            `;
          } else if (choice.kind === "synergy") {
            const syn = SYNERGY_MAP[choice.synergyId];
            const [r1, r2] = syn.requires;
            btn.className = "ph-card ph-card--duo";
            btn.style.setProperty("--card-accent", syn.accent);
            btn.innerHTML = `
              <span class="ph-card-key">${idx + 1}</span>
              <span class="ph-card-cat">DUO · SINERGIE</span>
              <div class="ph-card-icon">${syn.icon}</div>
              <h3 class="ph-card-title">${syn.name}</h3>
              <span class="ph-card-req">${ITEM_MAP[r1].icon} ${ITEM_MAP[r1].name} + ${ITEM_MAP[r2].icon} ${ITEM_MAP[r2].name}</span>
              <p class="ph-card-desc">${syn.description}</p>
              <span class="ph-card-stack">NU OCUPĂ SLOT</span>
            `;
          } else {
            btn.className = "ph-card ph-card--reserve";
            btn.style.setProperty("--card-accent", "#ffd166");
            btn.innerHTML = `
              <span class="ph-card-key">${idx + 1}</span>
              <span class="ph-card-cat">BONUS</span>
              <div class="ph-card-icon">💰</div>
              <h3 class="ph-card-title">Fond de Rezervă</h3>
              <p class="ph-card-desc">+40 HP instant, +5 HP maxim permanent și +35 aur.</p>
              <span class="ph-card-stack">BUILD COMPLET</span>
            `;
          }
          btn.addEventListener("click", () => this.cb.onPickCard(idx as 0 | 1 | 2));
          this.levelCardsEl.appendChild(btn);
        });
      }
    } else {
      this.levelModal.style.display = "none";
      this.lastLevelSignature = "";
    }

    // Pause modal (Solo frozen vs Co-op live)
    const pauseView = resolvePauseView(session, state.phase);
    this.pauseModal.style.display = pauseView.visible ? "flex" : "none";
    if (pauseView.visible) {
      this.pauseTitle.textContent = pauseView.title;
      this.pauseLiveBadge.style.display = pauseView.showLiveBadge ? "inline-flex" : "none";
      this.pauseSameBtn.style.display = pauseView.isCoop ? "none" : "inline-flex";
      this.pauseNewBtn.style.display = pauseView.isCoop ? "none" : "inline-flex";
      this.pauseMenuBtn.style.display = pauseView.isCoop ? "none" : "inline-flex";
      this.pauseLeaveBtn.style.display = pauseView.isCoop ? "inline-flex" : "none";
    }

    // Stage Clear modal (re-evaluates host controls every frame for mid-modal host transfer)
    const hostCtrl = resolveHostControls(session.mode, session.isHost, state.phase);
    const isCoop = session.mode === "coop";
    if (state.phase === "stageclear") {
      this.stageModal.style.display = "flex";
      const nextCfg = getStageConfig(state.stage + 1);
      this.stageTitle.textContent = `ETAPA ${state.stage} COMPLETĂ!`;
      this.stageSubtitle.textContent = `Urmează ${nextCfg.name} (${ENEMY_ARCHETYPES[nextCfg.bossKind].name}). Primești HP complet, +40 aur și un upgrade bonus.`;
      this.stageNextBtn.textContent = `Treci la Etapa ${state.stage + 1} (+1 upgrade & HP complet)`;
      this.stageNextBtn.disabled = !hostCtrl.canAct;
      this.stageNextBtn.style.display = hostCtrl.canAct ? "inline-flex" : "none";
      this.stageLobbyBtn.style.display = hostCtrl.showReturnLobby ? "inline-flex" : "none";
      this.stageWaitEl.style.display = hostCtrl.showWaiting ? "inline-flex" : "none";
      this.stageMenuBtn.style.display = isCoop ? "none" : "inline-flex";
      this.stageLeaveBtn.style.display = isCoop ? "inline-flex" : "none";
    } else {
      this.stageModal.style.display = "none";
    }

    // Victory / Defeat modal
    if (state.phase === "victory" || state.phase === "defeat") {
      this.endModal.style.display = "flex";
      const win = state.phase === "victory";
      const endSig = `${state.phase}:${state.stage}`;
      if (endSig !== this.lastEndSignature) {
        this.lastEndSignature = endSig;
        this.endTitle.textContent = win ? "VICTORIE!" : "AI CĂZUT ÎN ARENĂ";
        this.endTitle.style.color = win ? "#ffd166" : "#ff6b6b";
        this.endSubtitle.textContent = win
          ? `Ion Iliescu a fost doborât în Etapa ${state.stage} și Teleporterul a atins 100%!`
          : `Ai căzut în Etapa ${state.stage} (${stageCfg.name}) — încearcă alt candidat sau build!`;
        this.endLoopBtn.textContent = `Loop Infinit (Etapa ${state.stage + 1})`;
        this.endStats.innerHTML = `
          <div><span>Personaj</span><b>${charDef.icon} ${charDef.name}</b></div>
          <div><span>Etapă</span><b>Etapa ${state.stage}</b></div>
          <div><span>Durată</span><b>${formatClock(state.elapsed)}</b></div>
          <div><span>Dificultate</span><b style="color:${diff.color}">${diff.label}</b></div>
          <div><span>Inamici învinși</span><b>${state.totalKills}</b></div>
          <div><span>Nivel atins</span><b>Lv ${state.teamLevel}</b></div>
          <div><span>Seed</span><b id="ph-end-seed"></b></div>
        `;
        const endSeedEl = this.endStats.querySelector("#ph-end-seed");
        if (endSeedEl) endSeedEl.textContent = state.seedLabel;
        const itemHtml = ownedEntries.map(
          ([id, n]) =>
            `<span class="ph-item-chip" style="border-color:${ITEM_MAP[id].accent}">${ITEM_MAP[id].icon} ${ITEM_MAP[id].name} Lv ${n}</span>`,
        );
        const synHtml = p.synergies.map(
          (sid) =>
            `<span class="ph-item-chip ph-item-chip--duo" style="border-color:${SYNERGY_MAP[sid].accent}">${SYNERGY_MAP[sid].icon} ${SYNERGY_MAP[sid].name}</span>`,
        );
        this.endItems.innerHTML =
          itemHtml.length + synHtml.length > 0
            ? [...itemHtml, ...synHtml].join("")
            : `<span class="ph-muted">Niciun item adunat încă.</span>`;
      }
      // Update host controls every frame so mid-modal host disconnect enables the new host
      this.endLoopBtn.style.display = win && hostCtrl.canAct ? "inline-flex" : "none";
      this.endNewBtn.style.display = hostCtrl.canAct ? "inline-flex" : "none";
      this.endSameBtn.style.display = hostCtrl.canAct ? "inline-flex" : "none";
      this.endLobbyBtn.style.display = hostCtrl.showReturnLobby ? "inline-flex" : "none";
      this.endWaitEl.style.display = hostCtrl.showWaiting ? "inline-flex" : "none";
      this.endMenuBtn.style.display = isCoop ? "none" : "inline-flex";
      this.endLeaveBtn.style.display = isCoop ? "inline-flex" : "none";
    } else {
      this.endModal.style.display = "none";
      this.lastEndSignature = "";
    }
  }
}
