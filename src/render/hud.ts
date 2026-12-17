import { getDifficultyTier } from "../game/director";
import { ITEM_MAP, computePlayerStats } from "../game/items";
import type { ItemId, RunState } from "../game/types";

export interface HudCallbacks {
  onStart: (seedInput: string) => void;
  onSeedPreviewChange: (seedInput: string) => void;
  onPickCard: (cardIndex: 0 | 1 | 2) => void;
  onResume: () => void;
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

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export class HudController {
  private readonly root: HTMLElement;
  private readonly cb: HudCallbacks;

  private readonly titleOverlay: HTMLDivElement;
  private readonly seedInput: HTMLInputElement;
  private readonly hudLayer: HTMLDivElement;
  private readonly diffBadge: HTMLDivElement;
  private readonly clockEl: HTMLSpanElement;
  private readonly levelEl: HTMLSpanElement;
  private readonly xpFill: HTMLDivElement;
  private readonly goldEl: HTMLSpanElement;
  private readonly killsEl: HTMLSpanElement;
  private readonly seedPill: HTMLSpanElement;
  private readonly camBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly crosshairEl: HTMLDivElement;
  private readonly lockHintEl: HTMLDivElement;
  private readonly bleedBottom: HTMLDivElement;
  private readonly bleedLeft: HTMLDivElement;
  private readonly bleedRight: HTMLDivElement;
  private readonly rearArrow: HTMLDivElement;
  private readonly bossPanel: HTMLDivElement;
  private readonly bossFill: HTMLDivElement;
  private readonly bossHpText: HTMLSpanElement;
  private readonly tpBarWrap: HTMLDivElement;
  private readonly tpFill: HTMLDivElement;
  private readonly tpText: HTMLSpanElement;
  private readonly compassEl: HTMLDivElement;
  private readonly compassArrow: HTMLSpanElement;
  private readonly compassLabel: HTMLSpanElement;
  private readonly promptEl: HTMLDivElement;
  private readonly toastWrap: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly fireSkillBtn: HTMLButtonElement;
  private readonly fireSkillKey: HTMLSpanElement;
  private readonly fireSkillName: HTMLSpanElement;
  private readonly megaCdFill: HTMLDivElement;
  private readonly megaCdText: HTMLSpanElement;
  private readonly dashCdFill: HTMLDivElement;
  private readonly dashCdText: HTMLSpanElement;
  private readonly itemsBar: HTMLDivElement;
  private readonly levelModal: HTMLDivElement;
  private readonly levelCardsEl: HTMLDivElement;
  private readonly pauseModal: HTMLDivElement;
  private readonly endModal: HTMLDivElement;
  private readonly endTitle: HTMLHeadingElement;
  private readonly endSubtitle: HTMLParagraphElement;
  private readonly endStats: HTMLDivElement;
  private readonly endItems: HTMLDivElement;

  private lastLevelSignature = "";
  private lastItemsSignature = "";

  constructor(root: HTMLElement, initialSeed: string, cb: HudCallbacks) {
    this.root = root;
    this.cb = cb;

    // 1. Title screen overlay
    this.titleOverlay = document.createElement("div");
    this.titleOverlay.className = "ph-overlay ph-title-overlay";
    this.titleOverlay.innerHTML = `
      <div class="ph-title-card">
        <div class="ph-eyebrow">ALPHA v0.1 · GOLDEN HOUR · CO-OP READY</div>
        <h1 class="ph-logo">POLITICIANS HEAVEN</h1>
        <p class="ph-subtitle">Supraviețuiește hoardelor de dragoni, adună iteme din cufere și activează Teleporterul pentru a învinge Mega-Dragonul.</p>
        <div class="ph-seed-row">
          <label for="ph-seed-input">Seed hartă</label>
          <input id="ph-seed-input" type="text" maxlength="24" />
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-seed-rand" title="Seed aleatoriu">🎲</button>
        </div>
        <button type="button" class="ph-btn ph-btn--primary ph-btn--big" id="ph-play-btn">JOACĂ</button>
        <div class="ph-controls-hint">
          <span><b>WASD</b> Mișcare</span>
          <span><b>Mouse</b> Țintă (Auto-Foc · <b>Q</b> toggle)</span>
          <span><b>V</b> Cameră (Izometric / 3rd-Person)</span>
          <span><b>Click dreapta / E</b> Megafon</span>
          <span><b>Shift / Space</b> Dodge Roll (i-frames)</span>
          <span><b>F</b> Cufăr / Teleporter</span>
          <span><b>Esc</b> Pauză</span>
        </div>
      </div>
    `;
    this.root.appendChild(this.titleOverlay);

    this.seedInput = this.titleOverlay.querySelector("#ph-seed-input") as HTMLInputElement;
    this.seedInput.value = initialSeed;
    const randBtn = this.titleOverlay.querySelector("#ph-seed-rand") as HTMLButtonElement;
    const playBtn = this.titleOverlay.querySelector("#ph-play-btn") as HTMLButtonElement;

    randBtn.addEventListener("click", () => {
      const next = String(Math.floor(100000 + Math.random() * 899999));
      this.seedInput.value = next;
      this.cb.onSeedPreviewChange(next);
    });
    this.seedInput.addEventListener("change", () => {
      this.cb.onSeedPreviewChange(this.seedInput.value);
    });
    playBtn.addEventListener("click", () => {
      this.cb.onStart(this.seedInput.value);
    });

    // 2. Active HUD layer
    this.hudLayer = document.createElement("div");
    this.hudLayer.className = "ph-hud";
    this.hudLayer.style.display = "none";
    this.hudLayer.innerHTML = `
      <div class="ph-top-left">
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
            <span>MEGA-DRAGONUL DE FOC</span>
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
      <div class="ph-prompt" id="ph-prompt" style="display:none"></div>

      <div class="ph-bottom">
        <div class="ph-items-bar" id="ph-items-bar"></div>
        <div class="ph-bottom-row">
          <div class="ph-hp-wrap">
            <div class="ph-hp-track"><div class="ph-hp-fill" id="ph-hp-fill"></div></div>
            <span class="ph-hp-text" id="ph-hp-text">100 / 100</span>
          </div>
          <div class="ph-skills">
            <button type="button" class="ph-skill ph-skill--btn ph-skill--auto" id="ph-fire-btn" title="Comută Auto-Foc (Q)">
              <span class="ph-skill-key" id="ph-fire-key">AUTO · Q</span>
              <span class="ph-skill-icon">🔫</span>
              <span class="ph-skill-name" id="ph-fire-name">Auto-Foc</span>
            </button>
            <div class="ph-skill">
              <div class="ph-skill-cd" id="ph-mega-cd"></div>
              <span class="ph-skill-key">RMB</span>
              <span class="ph-skill-icon">📢</span>
              <span class="ph-skill-name" id="ph-mega-txt">Megafon</span>
            </div>
            <div class="ph-skill">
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

    this.diffBadge = this.hudLayer.querySelector("#ph-diff") as HTMLDivElement;
    this.clockEl = this.hudLayer.querySelector("#ph-clock") as HTMLSpanElement;
    this.levelEl = this.hudLayer.querySelector("#ph-lv") as HTMLSpanElement;
    this.xpFill = this.hudLayer.querySelector("#ph-xp-fill") as HTMLDivElement;
    this.goldEl = this.hudLayer.querySelector("#ph-gold") as HTMLSpanElement;
    this.killsEl = this.hudLayer.querySelector("#ph-kills") as HTMLSpanElement;
    this.seedPill = this.hudLayer.querySelector("#ph-seed-pill") as HTMLSpanElement;
    this.seedPill.textContent = `Seed: ${initialSeed}`;
    this.camBtn = this.hudLayer.querySelector("#ph-cam-btn") as HTMLButtonElement;
    this.muteBtn = this.hudLayer.querySelector("#ph-mute-btn") as HTMLButtonElement;
    this.crosshairEl = this.hudLayer.querySelector("#ph-crosshair") as HTMLDivElement;
    this.lockHintEl = this.hudLayer.querySelector("#ph-lock-hint") as HTMLDivElement;
    this.bleedBottom = this.hudLayer.querySelector("#ph-bleed-bottom") as HTMLDivElement;
    this.bleedLeft = this.hudLayer.querySelector("#ph-bleed-left") as HTMLDivElement;
    this.bleedRight = this.hudLayer.querySelector("#ph-bleed-right") as HTMLDivElement;
    this.rearArrow = this.hudLayer.querySelector("#ph-rear-arrow") as HTMLDivElement;
    this.bossPanel = this.hudLayer.querySelector("#ph-boss-panel") as HTMLDivElement;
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
    this.hpFill = this.hudLayer.querySelector("#ph-hp-fill") as HTMLDivElement;
    this.hpText = this.hudLayer.querySelector("#ph-hp-text") as HTMLSpanElement;
    this.fireSkillBtn = this.hudLayer.querySelector("#ph-fire-btn") as HTMLButtonElement;
    this.fireSkillKey = this.hudLayer.querySelector("#ph-fire-key") as HTMLSpanElement;
    this.fireSkillName = this.hudLayer.querySelector("#ph-fire-name") as HTMLSpanElement;
    this.megaCdFill = this.hudLayer.querySelector("#ph-mega-cd") as HTMLDivElement;
    this.megaCdText = this.hudLayer.querySelector("#ph-mega-txt") as HTMLSpanElement;
    this.dashCdFill = this.hudLayer.querySelector("#ph-dash-cd") as HTMLDivElement;
    this.dashCdText = this.hudLayer.querySelector("#ph-dash-txt") as HTMLSpanElement;
    this.itemsBar = this.hudLayer.querySelector("#ph-items-bar") as HTMLDivElement;

    this.camBtn.addEventListener("click", () => this.cb.onToggleCamera());
    this.muteBtn.addEventListener("click", () => this.cb.onToggleMute());
    this.fireSkillBtn.addEventListener("click", () => this.cb.onToggleAutoFire());
    (this.hudLayer.querySelector("#ph-pause-btn") as HTMLButtonElement).addEventListener("click", () => {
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

    // 4. Pause modal
    this.pauseModal = document.createElement("div");
    this.pauseModal.className = "ph-overlay ph-modal";
    this.pauseModal.style.display = "none";
    this.pauseModal.innerHTML = `
      <div class="ph-modal-box">
        <h2 class="ph-modal-title">PAUZĂ</h2>
        <div class="ph-modal-actions">
          <button type="button" class="ph-btn ph-btn--primary" id="ph-resume-btn">Continuă (Esc)</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-pause-same">Reîncearcă același seed</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-pause-new">Partidă nouă</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.pauseModal);
    (this.pauseModal.querySelector("#ph-resume-btn") as HTMLButtonElement).addEventListener("click", () => this.cb.onResume());
    (this.pauseModal.querySelector("#ph-pause-same") as HTMLButtonElement).addEventListener("click", () => this.cb.onRestartSameSeed());
    (this.pauseModal.querySelector("#ph-pause-new") as HTMLButtonElement).addEventListener("click", () => this.cb.onNewRun());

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
        <div class="ph-modal-actions">
          <button type="button" class="ph-btn ph-btn--primary" id="ph-end-new">Partidă nouă</button>
          <button type="button" class="ph-btn ph-btn--ghost" id="ph-end-same">Reîncearcă același seed</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.endModal);
    this.endTitle = this.endModal.querySelector("#ph-end-title") as HTMLHeadingElement;
    this.endSubtitle = this.endModal.querySelector("#ph-end-sub") as HTMLParagraphElement;
    this.endStats = this.endModal.querySelector("#ph-end-stats") as HTMLDivElement;
    this.endItems = this.endModal.querySelector("#ph-end-items") as HTMLDivElement;
    (this.endModal.querySelector("#ph-end-new") as HTMLButtonElement).addEventListener("click", () => this.cb.onNewRun());
    (this.endModal.querySelector("#ph-end-same") as HTMLButtonElement).addEventListener("click", () => this.cb.onRestartSameSeed());
  }

  setMode(mode: "title" | "game"): void {
    this.titleOverlay.style.display = mode === "title" ? "flex" : "none";
    this.hudLayer.style.display = mode === "game" ? "block" : "none";
    if (mode === "title") {
      this.levelModal.style.display = "none";
      this.pauseModal.style.display = "none";
      this.endModal.style.display = "none";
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

  update(state: RunState, localPlayerId: string, compass: CompassInfo, interactPrompt: string | null): void {
    const p = state.players[localPlayerId];
    if (!p) return;

    const diff = getDifficultyTier(state.elapsed);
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
    const stats = computePlayerStats(p.items, state.teamLevel);
    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;

    const megaPct = Math.min(100, (p.megaphoneCooldown / Math.max(0.1, stats.megaphoneCooldown)) * 100);
    this.megaCdFill.style.height = `${megaPct.toFixed(1)}%`;
    this.megaCdText.textContent = p.megaphoneCooldown > 0.05 ? `${p.megaphoneCooldown.toFixed(1)}s` : "Megafon";

    const dashPct = Math.min(100, (p.dashCooldown / Math.max(0.1, stats.dashCooldown)) * 100);
    this.dashCdFill.style.height = `${dashPct.toFixed(1)}%`;
    this.dashCdText.textContent = p.dashCooldown > 0.05 ? `${p.dashCooldown.toFixed(1)}s` : "Dodge";

    // Boss HP & Teleporter charge
    const boss = state.teleporter.bossId !== null ? state.enemies.find((e) => e.id === state.teleporter.bossId) : undefined;
    if (boss && boss.hp > 0) {
      this.bossPanel.style.display = "block";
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

    // Owned item strip (re-render only when stacks change)
    const ownedEntries = (Object.entries(p.items) as [ItemId, number][]).filter(([, n]) => n > 0);
    const itemSig = ownedEntries.map(([k, n]) => `${k}:${n}`).join(",");
    if (itemSig !== this.lastItemsSignature) {
      this.lastItemsSignature = itemSig;
      this.itemsBar.innerHTML = "";
      for (const [id, count] of ownedEntries) {
        const def = ITEM_MAP[id];
        const chip = document.createElement("div");
        chip.className = "ph-item-chip";
        chip.style.borderColor = def.accent;
        chip.title = `${def.name}: ${def.description}`;
        chip.innerHTML = `<span>${def.icon}</span><span class="ph-item-cnt">×${count}</span>`;
        this.itemsBar.appendChild(chip);
      }
    }

    // Level-up modal
    const pending = p.pendingLevelUps[0];
    if (state.phase === "levelup" && pending) {
      this.levelModal.style.display = "flex";
      const sig = `${state.teamLevel}:${pending.map((c) => (c.kind === "item" ? c.itemId : c.kind === "synergy" ? c.synergyId : "reserve")).join(",")}`;
      if (sig !== this.lastLevelSignature) {
        this.lastLevelSignature = sig;
        this.levelCardsEl.innerHTML = "";
        pending.forEach((choice, idx) => {
          const itemId = choice.kind === "item" ? choice.itemId : "vitalitate";
          const def = ITEM_MAP[itemId];
          const cur = p.items[itemId] ?? 0;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "ph-card";
          btn.style.setProperty("--card-accent", def.accent);
          btn.innerHTML = `
            <span class="ph-card-key">${idx + 1}</span>
            <span class="ph-card-cat">${def.tag}</span>
            <div class="ph-card-icon">${def.icon}</div>
            <h3 class="ph-card-title">${def.name}</h3>
            <p class="ph-card-desc">${def.description}</p>
            <span class="ph-card-stack">${cur > 0 ? `Ai deja ×${cur} → ×${cur + 1}` : "Nou · ×1"}</span>
          `;
          btn.addEventListener("click", () => this.cb.onPickCard(idx as 0 | 1 | 2));
          this.levelCardsEl.appendChild(btn);
        });
      }
    } else {
      this.levelModal.style.display = "none";
      this.lastLevelSignature = "";
    }

    // Pause modal
    this.pauseModal.style.display = state.phase === "paused" ? "flex" : "none";

    // Victory / Defeat modal
    if (state.phase === "victory" || state.phase === "defeat") {
      if (this.endModal.style.display !== "flex") {
        this.endModal.style.display = "flex";
        const win = state.phase === "victory";
        this.endTitle.textContent = win ? "VICTORIE!" : "AI CĂZUT ÎN ARENĂ";
        this.endTitle.style.color = win ? "#ffd166" : "#ff6b6b";
        this.endSubtitle.textContent = win
          ? "Mega-Dragonul a fost doborât și Teleporterul a atins 100%."
          : "Hoarda de dragoni a fost prea mare de data asta — încearcă alt build!";
        this.endStats.innerHTML = `
          <div><span>Durată</span><b>${formatClock(state.elapsed)}</b></div>
          <div><span>Dificultate</span><b style="color:${diff.color}">${diff.label}</b></div>
          <div><span>Dragoni învinși</span><b>${state.totalKills}</b></div>
          <div><span>Nivel atins</span><b>Lv ${state.teamLevel}</b></div>
          <div><span>Seed</span><b id="ph-end-seed"></b></div>
        `;
        const endSeedEl = this.endStats.querySelector("#ph-end-seed");
        if (endSeedEl) endSeedEl.textContent = state.seedLabel;
        this.endItems.innerHTML = ownedEntries.length
          ? ownedEntries
              .map(([id, n]) => `<span class="ph-item-chip" style="border-color:${ITEM_MAP[id].accent}">${ITEM_MAP[id].icon} ${ITEM_MAP[id].name} ×${n}</span>`)
              .join("")
          : `<span class="ph-muted">Niciun item adunat încă.</span>`;
      }
    } else {
      this.endModal.style.display = "none";
    }
  }
}
