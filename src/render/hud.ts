import { bribePrice, bribeRisk, canBribe } from "../game/bribe";
import { FREEZE_SEC, TERMS_TO_EXPIRE, type RuleKind } from "../game/court";
import { CHARACTERS } from "../game/characters";
import { REWIND_SEC } from "../game/bosses";
import { stationsFor } from "../game/campaign";
import { distanceTo, nearestStation } from "../game/campaign";
import { DISTRICT_RADIUS, METRO, STATIONS, areaAt } from "../game/city";
import { MAP_H, MAP_W, METRO_NOTE, drawCity, drawMap, mapAdvice } from "./cityMap";
import { LAW_MAP } from "../game/laws";
import { TICKET } from "../game/places";
import { ENEMY_ARCHETYPES, getDifficultyTier } from "../game/director";
import {
  type ComputedPlayerStats,
  describeLevel,
  EVOLUTIONS,
  EVOLVED_LEVEL,
  isChestHand,
  ITEM_MAP,
  levelAfterPick,
  MAX_ITEM_LEVEL,
  MAX_PASSIVE_SLOTS,
  MAX_WEAPON_SLOTS,
  playerStats,
} from "../game/items";
import { REVIVE_DURATION } from "../game/simulation";
import { NEWS } from "../game/news";
import { BAIE_NEAR, PLATFORM_MAP, platformDamageMult, tribunSpecialMult } from "../game/platforms";
import { PROMISE_MAP } from "../game/promises";
import { SYNERGY_MAP, duoCompletedBy } from "../game/synergies";
import type {
  CharacterId,
  EnemyKind,
  EnemyState,
  ItemId,
  ObjectiveKind,
  PlayerState,
  PromiseId,
  RunPhase,
  RunState,
  UpgradeChoice,
} from "../game/types";
import { bindFullscreenButton } from "./fullscreen";
import { drawGazette } from "./gazette";
import { INK } from "./palette";
import { inkHtml, setInk, type Printer } from "./print";

/** Said when a boss shows up, like a caption on the evening news. */
const BOSS_CAPTION: Partial<Record<EnemyKind, string>> = {
  mediaBoss: "ascunde-te de lumină și rupe-i antenele",
  justiceBoss: "fă ce strigă: după trei termene, fapta se prescrie",
  influencer: "patru la fel, dar numai unul are umbră",
  smecher: "fă-l să intre cu BMW-ul în stâlp",
};

/** The orders of Instanța Supremă, and what each of them means in practice. */
const ORDERS: Record<RuleKind, { shout: string; todo: string }> = {
  freeze: { shout: "Nimeni nu mișcă!", todo: "oprește-te până cade ciocanul" },
  out: { shout: "Toată lumea afară!", todo: "ieși din cercul roșu" },
  bar: { shout: "Toți la bară!", todo: "intră în cercul galben" },
  pairs: { shout: "Doi câte doi!", todo: "stai lângă un coleg, să se atingă inelele" },
};

/** Iliescu's three terms: the years on his bar, and the headline when each one starts. */
const TERMS = [
  { years: "1990–1992", title: "Ion Iliescu", caption: "1990: „pentru liniștea noastră”" },
  { years: "1992–1996", title: "Al doilea mandat", caption: "1992: „democrație originală”" },
  { years: "2000–2004", title: "S-a întors!", caption: "2000: „aproape de oameni”" },
] as const;
/** What happens between them: he turns back time, then he loses the elections of 1996 and waits for the next ones. */
const REWINDS = [
  { title: "Dă timpul înapoi!", caption: "sparge ceasurile cât limba face un tur" },
  { title: "A pierdut alegerile!", caption: "1996: sparge ceasurile, altfel revine întreg" },
] as const;

/** Choices that are not upgrades come on a paper of their own. */
const BALLOT_PAPERS: Partial<Record<UpgradeChoice["kind"], { eyebrow: string; title: string; stamp: string }>> = {
  platform: { eyebrow: "O alegi o dată și o ții toată partida", title: "Platforma electorală", stamp: "Votat" },
  law: { eyebrow: "Palatul Victoria, noaptea târziu", title: "Ordonanță de urgență", stamp: "Semnat" },
  swap: { eyebrow: "Piața Obor: dai una, iei alta de același nivel", title: "Schimb de arme", stamp: "Bătut palma" },
  metro: { eyebrow: "Magistrala M2", title: "Unde mergi?", stamp: "Compostat" },
};

/** How long a stamped ballot stays on screen before the pick counts. */
const VOTE_MS = 190;

export interface HudCallbacks {
  onPickCard: (cardIndex: 0 | 1 | 2) => void;
  /** The stamp comes down on a ballot, a moment before the pick counts. */
  onStamp: () => void;
  onBribe: () => void;
  onResume: () => void;
  onOpenSettings: () => void;
  onOpenCodex: () => void;
  onAdvanceStage: (promise?: PromiseId) => void;
  /** Both tell whether the browser really let them copy. */
  onCopyDaily: () => Promise<boolean>;
  onCopyGazette: (page: HTMLCanvasElement) => Promise<boolean>;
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

const OBJECTIVE_LABEL: Record<ObjectiveKind, string> = {
  signatures: "Strânge semnături",
  conference: "Conferință de presă",
  files: "Dosare xeroxate",
  thieves: "Hoți prinși",
  editors: "Duel cu Redactorii-Șefi",
};

/** An arrow on the edge of the screen towards something the player cannot see yet. */
export interface CompassInfo {
  screenX: number;
  screenY: number;
  angleRad: number;
  distanceMeters: number;
  label: string;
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
  /** False while somebody is still falling: the page that ends the stage or the run waits. */
  curtain?: boolean;
  /** False while somebody important is still falling: the ballot can wait for half a second. */
  cards?: boolean;
  /** The end of the run, as the press saw it. */
  photo?: HTMLCanvasElement | null;
  downedAllies: DownedIndicator[];
}

export function resolvePauseView(
  session: HudSessionView,
  phase: RunPhase,
): { visible: boolean; title: string; showLiveBadge: boolean; isCoop: boolean } {
  if (session.mode === "coop") {
    return {
      visible: session.localPauseOpen && phase === "playing",
      title: "Meniu",
      showLiveBadge: true,
      isCoop: true,
    };
  }
  return {
    visible: phase === "paused",
    title: "Pauză publicitară",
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

interface CardView {
  tag: string;
  icon: string;
  name: string;
  summary: string;
  milestone?: string;
  /** Tells the player what this pick leads to: a Duo it completes, or the passive its evolution needs. */
  hint: string;
  levels: string;
  /** Platforms show what they reward and what they punish. */
  good?: string;
  bad?: string;
  short?: string;
}

/** What a boss is up to, in two words next to its name. */
export function bossDoing(boss: Pick<EnemyState, "van" | "court" | "stunTimer">): string | null {
  if (boss.van) {
    const { antennas, offAir } = boss.van;
    if (boss.stunTimer > 0 || antennas === 0) return "fără semnal";
    if (offAir > 0) return "se instalează";
    return antennas === 1 ? "o antenă" : `${antennas} antene`;
  }
  if (boss.court) return boss.stunTimer > 0 ? "s-a prescris" : `termen ${boss.court.terms} din ${TERMS_TO_EXPIRE}`;
  return null;
}

/** Live feedback on whether the player is playing their platform's style. */
export interface PlatformView {
  fill: number;
  text: string;
  good: boolean;
}

export function platformView(
  p: Pick<PlayerState, "platform" | "platformMeter" | "x" | "z" | "yaw" | "characterId" | "megaphoneCooldown">,
  stats: Pick<ComputedPlayerStats, "specialRadius" | "specialCooldown">,
  everyone: readonly Pick<EnemyState, "x" | "z" | "hp" | "radius" | "convincedTimer">[],
): PlatformView | null {
  if (!p.platform) return null;
  const enemies = everyone.filter((e) => e.hp > 0 && !e.convincedTimer);
  if (p.platform === "fugar" || p.platform === "baricada") {
    const mult = platformDamageMult(p, 0, false);
    return { fill: p.platformMeter, text: `damage ×${mult.toFixed(1)}`, good: mult >= 1 };
  }
  const within = (radius: number): number =>
    enemies.filter((e) => Math.hypot(e.x - p.x, e.z - p.z) - e.radius <= radius).length;
  if (p.platform === "baie") {
    const near = within(BAIE_NEAR);
    const mult = platformDamageMult(p, near > 0 ? 0 : Infinity, false);
    return { fill: Math.min(1, near / 8), text: `${near > 0 ? near : "nimeni"} lângă tine · ×${Number(mult.toFixed(2))}`, good: near > 0 };
  }
  const spec = CHARACTERS[p.characterId].special;
  const fill = 1 - Math.min(1, p.megaphoneCooldown / Math.max(0.1, stats.specialCooldown));
  if (p.megaphoneCooldown > 0.05) return { fill, text: "loviturile reîncarcă Speciala", good: false };
  if (spec.kind === "whiskey") return { fill, text: "Speciala e gata: arunc-o în grămadă", good: true };
  const cosHalf = Math.cos(spec.angleRad * 0.5);
  const caught =
    spec.kind === "cone"
      ? enemies.filter((e) => {
          const dx = e.x - p.x;
          const dz = e.z - p.z;
          const d = Math.hypot(dx, dz) || 1;
          return d - e.radius <= stats.specialRadius && (dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)) / d >= cosHalf;
        }).length
      : within(stats.specialRadius);
  return { fill, text: `Speciala e gata: ${caught} prinși · ×${tribunSpecialMult(caught).toFixed(1)}`, good: caught >= 5 };
}

/** Answers on the button itself: the messages of the fight are hidden while a page is open. */
async function sayCopied(btn: HTMLButtonElement, copying: Promise<boolean>): Promise<void> {
  const label = (btn.dataset.label ??= btn.textContent ?? "");
  btn.textContent = (await copying) ? "Copiat, lipește-l în chat!" : "Browserul nu mă lasă";
  window.setTimeout(() => (btn.textContent = label), 2200);
}

/** Offered when nothing is left to upgrade. */
const RESERVE_CARD: CardView = {
  tag: "BONUS",
  icon: "💰",
  name: "Fond de Rezervă",
  summary: "+40 viață pe loc, +5 viață maximă și +35 aur.",
  hint: "",
  levels: "Build complet",
  short: "+40 viață, +5 maximă, +35 aur",
};

/** One box of the ballot paper: number, electoral sign, name, and what you get. Only our own texts go in here. */
function ballotHtml(card: CardView, nr: number, stamp: string): string {
  return inkHtml(`
    <span class="ph-ballot-nr">${nr}</span>
    <span class="ph-ballot-sign">${card.icon}</span>
    <b>${card.name}</b>
    <span class="ph-tag">${card.tag}</span>
    <p>${card.summary}</p>
    ${card.good ? `<p class="ph-good">▲ ${card.good}</p>` : ""}
    ${card.bad ? `<p class="ph-bad">▼ ${card.bad}</p>` : ""}
    ${card.milestone ? `<p class="ph-ballot-more">${card.milestone}</p>` : ""}
    ${card.hint ? `<p class="ph-ballot-hint">${card.hint}</p>` : ""}
    <span class="ph-ballot-foot">${card.levels}</span>
    <span class="ph-stamp">${stamp}</span>
  `);
}

export function describeCard(p: Pick<PlayerState, "items" | "synergies">, choice: Exclude<UpgradeChoice, { kind: "reserve" }>): CardView {
  if (choice.kind === "platform") {
    const { icon, name, play, good, bad, short } = PLATFORM_MAP[choice.platformId];
    return { tag: "PLATFORMĂ", icon, name, summary: play, hint: "", levels: "Toată partida", good, bad, short };
  }
  if (choice.kind === "law") {
    const { icon, name, effect } = LAW_MAP[choice.lawId];
    return { tag: "ORDONANȚĂ", icon, name, summary: effect, hint: "", levels: "Toată partida" };
  }
  if (choice.kind === "keep") {
    return { tag: "OBOR", icon: "✋", name: "Mai mă gândesc", summary: "Rămâi cu armele tale.", hint: "Oferta nu se repetă.", levels: "Fără schimb" };
  }
  if (choice.kind === "swap") {
    const from = ITEM_MAP[choice.from];
    const to = ITEM_MAP[choice.to];
    const level = p.items[choice.from];
    return { tag: to.tag, icon: to.icon, name: to.name, summary: describeLevel(choice.to, level).summary, hint: `Dai ${from.icon} ${from.name}`, levels: `Nivel ${level}` };
  }
  if (choice.kind === "metro") {
    const stop = METRO.find((m) => m.id === choice.stop)!;
    return { tag: "M2", icon: "🚇", name: stop.name, summary: `Biletul costă ${TICKET} aur.`, hint: "Rămâi pe peron până vine.", levels: "Metrou" };
  }
  const def = ITEM_MAP[choice.itemId];
  const cur = p.items[choice.itemId] ?? 0;
  const next = levelAfterPick(p.items, choice);
  const evo = EVOLUTIONS[choice.itemId];
  if (choice.kind === "evolve" && evo) {
    return { tag: "EVOLUȚIE", icon: evo.icon, name: evo.name, summary: evo.description, hint: `Din ${def.icon} ${def.name}`, levels: "Superarmă" };
  }
  const duo = duoCompletedBy(p.items, p.synergies, choice.itemId, next);
  const info = describeLevel(choice.itemId, next);
  const hint = duo
    ? `Pornește Duo: ${duo.icon} ${duo.name}`
    : evo
      ? `La nivelul 5, cu ${ITEM_MAP[evo.needs].icon}: ${evo.icon} ${evo.name}`
      : "";
  return {
    tag: def.tag,
    icon: def.icon,
    name: def.name,
    summary: info.summary,
    milestone: info.milestone?.replace(/^(PRAG|MAX) Lv \d: /, ""),
    hint,
    levels: next === MAX_ITEM_LEVEL ? "Nivel maxim" : cur === 0 ? (next > 1 ? `Nou, nivel ${next}` : "Nou") : `Nivel ${cur} → ${next}`,
  };
}

export interface BribeView {
  look: "safe" | "risky" | "poor" | "caught";
  title: string;
  text: string;
  /** For co-op, where it has to fit on one line. */
  short: string;
}

/** What the envelope under the ballots says: the price, and what can go wrong. Null when there is nobody to give it to. */
export function bribeView(p: Pick<PlayerState, "gold" | "bribes" | "insisted" | "caught" | "items" | "pendingLevelUps">): BribeView | null {
  if (p.caught) {
    return { look: "caught", title: "Flagrant!", text: "Banii rămân probă la dosar. Cătușele te așteaptă afară.", short: "banii rămân probă la dosar" };
  }
  if (!canBribe(p)) return null;
  const price = bribePrice(p);
  const title = `${p.insisted > 0 ? "Mai insiști?" : "Șpagă:"} ${price} aur`;
  if (p.gold < price) return { look: "poor", title, text: `Primești alte cărți, dar ai numai ${p.gold} aur.`, short: `ai numai ${p.gold}` };
  const risk = `${bribeRisk(p) * 100}%`;
  if (p.insisted > 0) {
    return { look: "risky", title, text: `Primești alte cărți sau te prind în flagrant (${risk}): pierzi tot aurul și vin cătușele.`, short: `${risk} să te prindă: pierzi tot aurul` };
  }
  return { look: "safe", title, text: `Primești alte cărți și nu te vede nimeni. Ai ${p.gold} aur.`, short: "alte cărți, nu te vede nimeni" };
}

export class HudController {
  private readonly root: HTMLElement;
  private readonly cb: HudCallbacks;
  private readonly printer: Printer;
  private voting = false;
  private announcedBoss = "";
  private bossTerm: 1 | 2 | 3 = 1;
  private announceTimer = 0;
  private lastAlliesSignature = "";

  private readonly hudLayer: HTMLDivElement;
  private readonly diffBadge: HTMLDivElement;
  private readonly stagePill: HTMLDivElement;
  private readonly biomePill: HTMLDivElement;
  private readonly clockEl: HTMLSpanElement;
  private readonly levelEl: HTMLSpanElement;
  private readonly xpFill: HTMLDivElement;
  private readonly goldEl: HTMLSpanElement;
  private readonly killsEl: HTMLSpanElement;
  private readonly camBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly crosshairEl: HTMLDivElement;
  private readonly lockHintEl: HTMLDivElement;
  private readonly blindEl: HTMLDivElement;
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
  private readonly tpLabel: HTMLSpanElement;
  private readonly newsEl: HTMLDivElement;
  private readonly newsText: HTMLSpanElement;
  private readonly newsTime: HTMLSpanElement;
  private readonly stagePromisesEl: HTMLDivElement;
  private readonly endDailyEl: HTMLDivElement;
  private lastPromiseSignature = "";
  private readonly tpText: HTMLSpanElement;
  private readonly compassLayer: HTMLDivElement;
  private readonly downedPills: HTMLDivElement[] = [];
  private readonly downedBanner: HTMLDivElement;
  private readonly downedBannerText: HTMLSpanElement;
  private readonly downedBannerFill: HTMLDivElement;
  private readonly promptEl: HTMLDivElement;
  private readonly toastWrap: HTMLDivElement;
  private readonly metEl: HTMLElement;
  private readonly coopLevelStrip: HTMLDivElement;
  private readonly hpFill: HTMLDivElement;
  private readonly hpText: HTMLSpanElement;
  private readonly hpSpare: HTMLSpanElement;
  private readonly vitalsEl: HTMLDivElement;
  private readonly alliesEl: HTMLDivElement;
  private readonly announceEl: HTMLDivElement;
  private readonly platformEl: HTMLDivElement;
  private readonly platformName: HTMLSpanElement;
  private readonly platformFill: HTMLDivElement;
  private readonly platformText: HTMLSpanElement;
  private readonly fireSkillBtn: HTMLButtonElement;
  private readonly fireSkillIcon: HTMLSpanElement;
  private readonly fireSkillName: HTMLSpanElement;
  private readonly megaSkillTile: HTMLDivElement;
  private readonly megaSkillIcon: HTMLSpanElement;
  private readonly megaCdFill: HTMLDivElement;
  private readonly megaCdText: HTMLSpanElement;
  private readonly sprintTile: HTMLDivElement;
  private readonly dashCdFill: HTMLDivElement;
  private readonly dashCdText: HTMLSpanElement;
  private readonly itemsBar: HTMLDivElement;
  private readonly lawEl: HTMLSpanElement;
  private readonly orderEl: HTMLDivElement;
  private readonly liveEl: HTMLDivElement;
  private readonly pardonEl: HTMLSpanElement;
  private readonly levelModal: HTMLDivElement;
  private readonly levelCardsEl: HTMLDivElement;
  /** Under the ballots: a wide one in solo, a single line in co-op. */
  private readonly bribeBtn: HTMLButtonElement;
  private readonly coopBribeBtn: HTMLButtonElement;
  private readonly pauseModal: HTMLDivElement;
  private readonly mapModal: HTMLDivElement;
  private readonly mapInk: CanvasRenderingContext2D;
  private mapCity: { seed: number; canvas: HTMLCanvasElement } | null = null;
  private mapDrawnAt = 0;
  private readonly pauseTitle: HTMLHeadingElement;
  private readonly pauseSeed: HTMLSpanElement;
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
  private readonly gazette: HTMLCanvasElement;
  private readonly endLoopBtn: HTMLButtonElement;
  private readonly endNewBtn: HTMLButtonElement;
  private readonly endSameBtn: HTMLButtonElement;
  private readonly endLobbyBtn: HTMLButtonElement;
  private readonly endWaitEl: HTMLDivElement;
  private readonly endMenuBtn: HTMLButtonElement;
  private readonly endLeaveBtn: HTMLButtonElement;

  private lastSway = 0;
  private lastLevelSignature = "";
  private lastCoopLevelSignature = "";
  private lastItemsSignature = "";
  private lastCharacterId: CharacterId | "" = "";
  private lastEndSignature = "";

  constructor(root: HTMLElement, cb: HudCallbacks, printer: Printer) {
    this.root = root;
    this.cb = cb;
    this.printer = printer;

    // 1. Active HUD layer
    this.hudLayer = document.createElement("div");
    this.hudLayer.className = "ph-hud";
    this.hudLayer.style.display = "none";
    this.hudLayer.innerHTML = inkHtml(`
      <div class="ph-blind" id="ph-blind"></div>
      <div class="ph-top-left">
        <div class="ph-diff-pill" id="ph-diff">
          <span class="ph-clock" id="ph-clock">00:00</span>
          <span class="ph-diff-label">UȘOR</span>
        </div>
        <div class="ph-stage-row">
          <span class="ph-stage-pill" id="ph-stage-pill"></span>
          <span class="ph-biome-pill" id="ph-biome-pill"></span>
        </div>
        <div class="ph-xp-box" title="Nivelul echipei">
          <span class="ph-lv" id="ph-lv">1</span>
          <div class="ph-xp-track"><div class="ph-xp-fill" id="ph-xp-fill"></div></div>
        </div>
        <div class="ph-counters">
          <span class="ph-counter" title="Aur"><span id="ph-gold-icon"></span> <b id="ph-gold">0</b></span>
          <span class="ph-counter" title="Inamici doborâți"><span id="ph-kills-icon"></span> <b id="ph-kills">0</b></span>
          <span class="ph-counter" id="ph-law" style="display:none"></span>
          <span class="ph-counter" id="ph-pardon" title="Prima lovitură mortală nu se pune" style="display:none"></span>
        </div>
        <div class="ph-allies" id="ph-allies"></div>
      </div>

      <div class="ph-top-center">
        <div class="ph-boss-panel" id="ph-boss-panel" style="display:none">
          <div class="ph-boss-head">
            <span><span id="ph-boss-name"></span><span class="ph-boss-phase" id="ph-boss-phase" style="display:none"></span></span>
            <span id="ph-boss-hp"></span>
          </div>
          <div class="ph-boss-track"><div class="ph-boss-fill" id="ph-boss-fill"></div></div>
        </div>
        <div class="ph-tp-bar" id="ph-tp-bar" style="display:none">
          <div class="ph-tp-head"><span id="ph-tp-label"></span><span id="ph-tp-text">0%</span></div>
          <div class="ph-tp-track"><div class="ph-tp-fill" id="ph-tp-fill"></div></div>
        </div>
        <div class="ph-news" id="ph-news" style="display:none">
          <span class="ph-news-tag">Breaking News</span>
          <span class="ph-news-text" id="ph-news-text"></span>
          <span class="ph-news-time" id="ph-news-time"></span>
        </div>
        <div class="ph-toast-wrap" id="ph-toasts"></div>
      </div>

      <aside class="ph-met" id="ph-met"><canvas></canvas><div><span class="ph-met-new">Nou pe teren</span><b></b><p></p></div></aside>

      <div class="ph-top-right">
        <button type="button" class="ph-corner-btn" id="ph-cam-btn" title="Schimbă camera (V)"></button>
        <button type="button" class="ph-corner-btn" id="ph-mute-btn" title="Sunet (M)"></button>
        <button type="button" class="ph-corner-btn" id="ph-pause-btn">Meniu · Esc</button>
      </div>

      <div class="ph-bleed ph-bleed--bottom" id="ph-bleed-bottom"></div>
      <div class="ph-bleed ph-bleed--left" id="ph-bleed-left"></div>
      <div class="ph-bleed ph-bleed--right" id="ph-bleed-right"></div>
      <div class="ph-rear-arrow" id="ph-rear-arrow">Vin din spate!</div>

      <div class="ph-crosshair" id="ph-crosshair" style="display:none"><i></i><i></i><i></i><i></i></div>
      <div class="ph-lock-hint" id="ph-lock-hint" style="display:none">Apasă pe ecran ca să miști camera, sau <b>V</b> pentru camera de sus</div>

      <div class="ph-announce" id="ph-announce" style="display:none"><b></b><span></span></div>
      <div class="ph-order" id="ph-order" style="display:none"><b></b><span></span><div class="ph-order-track"><i></i></div></div>
      <div class="ph-live" id="ph-live" style="display:none"><i></i><i></i><i></i><i></i><b>În direct</b></div>

      <div id="ph-compasses"></div>

      <div class="ph-downed-banner" id="ph-downed-banner" style="display:none">
        <span id="ph-downed-banner-txt"></span>
        <div class="ph-downed-track"><div class="ph-downed-fill" id="ph-downed-fill"></div></div>
      </div>

      <div class="ph-vitals" id="ph-vitals">
        <div class="ph-hp-line">
          <span class="ph-hp-text" id="ph-hp-text">100</span>
          <span class="ph-hp-spare" id="ph-hp-spare"></span>
        </div>
        <div class="ph-hp-track"><div class="ph-hp-fill" id="ph-hp-fill"></div></div>
        <div class="ph-platform" id="ph-platform" style="display:none">
          <span class="ph-platform-name" id="ph-platform-name"></span>
          <div class="ph-platform-track"><div class="ph-platform-fill" id="ph-platform-fill"></div></div>
          <span class="ph-platform-text" id="ph-platform-text"></span>
        </div>
      </div>

      <div class="ph-bottom">
        <div class="ph-prompt" id="ph-prompt" style="display:none"></div>
        <div class="ph-coop-strip" id="ph-coop-strip" style="display:none"></div>
        <button type="button" class="ph-bribe" id="ph-coop-bribe" style="display:none"></button>
        <div class="ph-items-bar" id="ph-items-bar"></div>
      </div>

      <div class="ph-skills">
        <button type="button" class="ph-skill ph-skill--on" id="ph-fire-btn">
          <kbd id="ph-fire-key">Q</kbd>
          <span class="ph-skill-icon" id="ph-fire-icon"></span>
          <span class="ph-skill-name" id="ph-fire-name"></span>
        </button>
        <div class="ph-skill" id="ph-mega-tile">
          <div class="ph-skill-cd" id="ph-mega-cd"></div>
          <kbd>E</kbd>
          <span class="ph-skill-icon" id="ph-mega-icon"></span>
          <span class="ph-skill-name" id="ph-mega-txt"></span>
        </div>
        <div class="ph-skill" id="ph-sprint-tile" title="Ține Shift apăsat: alergi mai repede, dar tragi strâmb">
          <kbd>Shift</kbd>
          <span class="ph-skill-icon">👟</span>
          <span class="ph-skill-name">Sprint</span>
        </div>
        <div class="ph-skill" id="ph-dash-tile" title="Dodge (Space)">
          <div class="ph-skill-cd" id="ph-dash-cd"></div>
          <kbd>Space</kbd>
          <span class="ph-skill-icon">🤸</span>
          <span class="ph-skill-name" id="ph-dash-txt">Dodge</span>
        </div>
      </div>
    `);
    this.root.appendChild(this.hudLayer);
    setInk(this.hudLayer.querySelector("#ph-gold-icon")!, "💰", INK.paper);
    setInk(this.hudLayer.querySelector("#ph-kills-icon")!, "💀", INK.paper);

    this.stagePill = this.hudLayer.querySelector("#ph-stage-pill") as HTMLDivElement;
    this.biomePill = this.hudLayer.querySelector("#ph-biome-pill") as HTMLDivElement;
    this.diffBadge = this.hudLayer.querySelector("#ph-diff") as HTMLDivElement;
    this.clockEl = this.hudLayer.querySelector("#ph-clock") as HTMLSpanElement;
    this.levelEl = this.hudLayer.querySelector("#ph-lv") as HTMLSpanElement;
    this.xpFill = this.hudLayer.querySelector("#ph-xp-fill") as HTMLDivElement;
    this.goldEl = this.hudLayer.querySelector("#ph-gold") as HTMLSpanElement;
    this.killsEl = this.hudLayer.querySelector("#ph-kills") as HTMLSpanElement;
    this.camBtn = this.hudLayer.querySelector("#ph-cam-btn") as HTMLButtonElement;
    this.muteBtn = this.hudLayer.querySelector("#ph-mute-btn") as HTMLButtonElement;
    this.pauseBtn = this.hudLayer.querySelector("#ph-pause-btn") as HTMLButtonElement;
    this.crosshairEl = this.hudLayer.querySelector("#ph-crosshair") as HTMLDivElement;
    this.lockHintEl = this.hudLayer.querySelector("#ph-lock-hint") as HTMLDivElement;
    this.blindEl = this.hudLayer.querySelector("#ph-blind") as HTMLDivElement;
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
    this.newsEl = this.hudLayer.querySelector("#ph-news") as HTMLDivElement;
    this.newsText = this.hudLayer.querySelector("#ph-news-text") as HTMLSpanElement;
    this.newsTime = this.hudLayer.querySelector("#ph-news-time") as HTMLSpanElement;
    this.tpLabel = this.hudLayer.querySelector("#ph-tp-label") as HTMLSpanElement;
    this.tpText = this.hudLayer.querySelector("#ph-tp-text") as HTMLSpanElement;
    this.compassLayer = this.hudLayer.querySelector("#ph-compasses") as HTMLDivElement;
    this.promptEl = this.hudLayer.querySelector("#ph-prompt") as HTMLDivElement;
    this.toastWrap = this.hudLayer.querySelector("#ph-toasts") as HTMLDivElement;
    this.metEl = this.hudLayer.querySelector("#ph-met") as HTMLElement;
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
    this.lawEl = this.hudLayer.querySelector("#ph-law") as HTMLSpanElement;
    this.pardonEl = this.hudLayer.querySelector("#ph-pardon") as HTMLSpanElement;
    this.orderEl = this.hudLayer.querySelector("#ph-order") as HTMLDivElement;
    this.liveEl = this.hudLayer.querySelector("#ph-live") as HTMLDivElement;
    this.hpFill = this.hudLayer.querySelector("#ph-hp-fill") as HTMLDivElement;
    this.hpText = this.hudLayer.querySelector("#ph-hp-text") as HTMLSpanElement;
    this.hpSpare = this.hudLayer.querySelector("#ph-hp-spare") as HTMLSpanElement;
    this.vitalsEl = this.hudLayer.querySelector("#ph-vitals") as HTMLDivElement;
    this.alliesEl = this.hudLayer.querySelector("#ph-allies") as HTMLDivElement;
    this.announceEl = this.hudLayer.querySelector("#ph-announce") as HTMLDivElement;
    this.platformEl = this.hudLayer.querySelector("#ph-platform") as HTMLDivElement;
    this.platformName = this.hudLayer.querySelector("#ph-platform-name") as HTMLSpanElement;
    this.platformFill = this.hudLayer.querySelector("#ph-platform-fill") as HTMLDivElement;
    this.platformText = this.hudLayer.querySelector("#ph-platform-text") as HTMLSpanElement;
    this.fireSkillBtn = this.hudLayer.querySelector("#ph-fire-btn") as HTMLButtonElement;
    this.fireSkillIcon = this.hudLayer.querySelector("#ph-fire-icon") as HTMLSpanElement;
    this.fireSkillName = this.hudLayer.querySelector("#ph-fire-name") as HTMLSpanElement;
    this.megaSkillTile = this.hudLayer.querySelector("#ph-mega-tile") as HTMLDivElement;
    this.megaSkillIcon = this.hudLayer.querySelector("#ph-mega-icon") as HTMLSpanElement;
    this.megaCdFill = this.hudLayer.querySelector("#ph-mega-cd") as HTMLDivElement;
    this.megaCdText = this.hudLayer.querySelector("#ph-mega-txt") as HTMLSpanElement;
    this.sprintTile = this.hudLayer.querySelector("#ph-sprint-tile") as HTMLDivElement;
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
      <div class="ph-sheet ph-vote-box">
        <span class="ph-note" id="ph-level-eyebrow"></span>
        <h2 class="ph-modal-title" id="ph-level-title"></h2>
        <div class="ph-ballots" id="ph-level-cards"></div>
        <button type="button" class="ph-bribe" id="ph-bribe"></button>
        <p class="ph-note">Apasă <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> sau alege cu mouse-ul</p>
      </div>
    `;
    this.root.appendChild(this.levelModal);
    this.levelCardsEl = this.levelModal.querySelector("#ph-level-cards") as HTMLDivElement;
    this.bribeBtn = this.levelModal.querySelector("#ph-bribe") as HTMLButtonElement;
    this.coopBribeBtn = this.hudLayer.querySelector("#ph-coop-bribe") as HTMLButtonElement;
    for (const btn of [this.bribeBtn, this.coopBribeBtn]) {
      btn.addEventListener("click", () => {
        btn.blur(); // or Enter would insist
        this.offerBribe();
      });
    }

    // 3. Pause modal (frozen in Solo; live non-pausing overlay in Co-op)
    this.pauseModal = document.createElement("div");
    this.pauseModal.className = "ph-overlay ph-modal";
    this.pauseModal.style.display = "none";
    this.pauseModal.innerHTML = `
      <div class="ph-sheet ph-pause-box">
        <span class="ph-live-badge" id="ph-pause-live" style="display:none">Jocul continuă</span>
        <h2 class="ph-modal-title" id="ph-pause-title"></h2>
        <div class="ph-pause-actions">
          <button type="button" class="ph-btn ph-btn--yellow" id="ph-resume-btn">Continuă</button>
          <button type="button" class="ph-btn" id="ph-pause-codex">Arme și pasive</button>
          <button type="button" class="ph-btn" id="ph-pause-settings">Setări</button>
          <button type="button" class="ph-btn" id="ph-pause-fullscreen"></button>
          <button type="button" class="ph-btn" id="ph-pause-new">Partidă nouă</button>
          <button type="button" class="ph-btn" id="ph-pause-same">Același seed, de la capăt</button>
          <button type="button" class="ph-btn" id="ph-pause-menu">Alt candidat</button>
          <button type="button" class="ph-btn ph-btn--red" id="ph-pause-leave" style="display:none">Ieși din coaliție</button>
        </div>
        <dl class="ph-keys">
          <dt>WASD</dt><dd>mergi</dd><dt>Shift</dt><dd>ții apăsat: sprint</dd><dt>Space</dt><dd>Dodge</dd><dt>E</dt><dd>Speciala (și click dreapta)</dd>
          <dt>Q</dt><dd>trage singur sau nu</dd><dt>F</dt><dd>cufere, urne, locuri</dd><dt>V</dt><dd>schimbi camera</dd><dt>M</dt><dd>sunet</dd>
          <dt>TAB</dt><dd>harta orașului</dd>
        </dl>
        <span class="ph-note" id="ph-pause-seed"></span>
      </div>
    `;
    this.root.appendChild(this.pauseModal);
    this.pauseTitle = this.pauseModal.querySelector("#ph-pause-title") as HTMLHeadingElement;
    this.pauseSeed = this.pauseModal.querySelector("#ph-pause-seed") as HTMLSpanElement;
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

    // The map of the city, on TAB
    this.mapModal = document.createElement("div");
    this.mapModal.className = "ph-overlay ph-modal";
    this.mapModal.style.display = "none";
    this.mapModal.innerHTML = `
      <div class="ph-sheet ph-map">
        <canvas width="${MAP_W}" height="${MAP_H}" aria-label="Harta orașului"></canvas>
        <div class="ph-map-side">
          <h2 class="ph-modal-title">București</h2>
          <h3 id="ph-map-title"></h3>
          <p id="ph-map-text"></p>
          <ul class="ph-map-key">
            <li><i class="ph-key-you"></i>tu</li>
            <li><i class="ph-key-open"></i>secție deschisă, cu bossul ei</li>
            <li><i class="ph-key-gift"></i>îți dă ceva, o dată</li>
            <li><i class="ph-key-metro">M</i>${METRO_NOTE}</li>
          </ul>
          <p class="ph-note"><kbd>TAB</kbd> închide harta</p>
        </div>
      </div>
    `;
    this.root.appendChild(this.mapModal);
    this.mapInk = this.mapModal.querySelector("canvas")!.getContext("2d")!;

    // 4b. Stage Clear modal
    this.stageModal = document.createElement("div");
    this.stageModal.className = "ph-overlay ph-modal";
    this.stageModal.style.display = "none";
    this.stageModal.innerHTML = `
      <div class="ph-sheet ph-vote-box">
        <span class="ph-note">Voturile sunt numărate</span>
        <h2 class="ph-modal-title" id="ph-stage-title"></h2>
        <p class="ph-subtitle" id="ph-stage-sub"></p>
        <div class="ph-ballots" id="ph-stage-promises"></div>
        <div class="ph-wait" id="ph-stage-wait" style="display:none">Alege cine conduce coaliția…</div>
        <div class="ph-modal-actions">
          <button type="button" class="ph-btn ph-btn--yellow" id="ph-stage-next"></button>
          <button type="button" class="ph-btn" id="ph-stage-lobby" style="display:none">Înapoi la coaliție</button>
          <button type="button" class="ph-btn" id="ph-stage-menu">Alt candidat</button>
          <button type="button" class="ph-btn ph-btn--red" id="ph-stage-leave" style="display:none">Ieși din coaliție</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.stageModal);
    this.stagePromisesEl = this.stageModal.querySelector("#ph-stage-promises") as HTMLDivElement;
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
      <div class="ph-end-box">
        <canvas class="ph-gazette" id="ph-gazette" role="img"></canvas>
        <div class="ph-end-daily" id="ph-end-daily" style="display:none"><span></span><button type="button" class="ph-btn ph-btn--sm">Copiază rezultatul</button></div>
        <div class="ph-wait" id="ph-end-wait" style="display:none">Alege cine conduce coaliția…</div>
        <div class="ph-modal-actions">
          <button type="button" class="ph-btn ph-btn--yellow" id="ph-end-loop" style="display:none">Mai departe</button>
          <button type="button" class="ph-btn ph-btn--yellow" id="ph-end-new">Din nou <kbd>R</kbd></button>
          <button type="button" class="ph-btn" id="ph-end-same">Același seed</button>
          <button type="button" class="ph-btn" id="ph-end-lobby" style="display:none">Înapoi la coaliție</button>
          <button type="button" class="ph-btn" id="ph-end-menu">Alt candidat</button>
          <button type="button" class="ph-btn" id="ph-end-copy">Copiază ziarul</button>
          <button type="button" class="ph-btn ph-btn--red" id="ph-end-leave" style="display:none">Ieși din coaliție</button>
        </div>
      </div>
    `;
    this.root.appendChild(this.endModal);
    this.gazette = this.endModal.querySelector("#ph-gazette") as HTMLCanvasElement;
    const copyBtn = this.endModal.querySelector("#ph-end-copy") as HTMLButtonElement;
    copyBtn.addEventListener("click", () => void sayCopied(copyBtn, this.cb.onCopyGazette(this.gazette)));
    this.endLoopBtn = this.endModal.querySelector("#ph-end-loop") as HTMLButtonElement;
    this.endNewBtn = this.endModal.querySelector("#ph-end-new") as HTMLButtonElement;
    this.endSameBtn = this.endModal.querySelector("#ph-end-same") as HTMLButtonElement;
    this.endLobbyBtn = this.endModal.querySelector("#ph-end-lobby") as HTMLButtonElement;
    this.endWaitEl = this.endModal.querySelector("#ph-end-wait") as HTMLDivElement;
    this.endMenuBtn = this.endModal.querySelector("#ph-end-menu") as HTMLButtonElement;
    this.endLeaveBtn = this.endModal.querySelector("#ph-end-leave") as HTMLButtonElement;
    this.endDailyEl = this.endModal.querySelector("#ph-end-daily") as HTMLDivElement;
    const dailyBtn = this.endDailyEl.querySelector("button")!;
    dailyBtn.addEventListener("click", () => void sayCopied(dailyBtn, this.cb.onCopyDaily()));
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
      this.coopLevelStrip.style.display = this.coopBribeBtn.style.display = "none";
      this.downedBanner.style.display = "none";
      for (const pill of this.downedPills) pill.style.display = "none";
    }
  }

  private lastAudioSig = "";

  setMuted(muted: boolean): void {
    setInk(this.muteBtn, muted ? "🔇" : "🔊", INK.paper);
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
    this.fireSkillBtn.classList.toggle("ph-skill--on", enabled);
    this.fireSkillName.textContent = enabled ? "Automat" : "Manual";
    this.fireSkillBtn.title = enabled ? "Trage singur spre cursor. Q: tragi tu, cu click stânga" : "Tragi cu click stânga. Q: trage singur";
  }

  setThreatBleed(bleed: ThreatBleed): void {
    this.bleedBottom.style.opacity = bleed.bottom.toFixed(2);
    this.bleedLeft.style.opacity = bleed.bottomLeft.toFixed(2);
    this.bleedRight.style.opacity = bleed.bottomRight.toFixed(2);
    this.rearArrow.style.opacity = bleed.bottom > 0.42 ? Math.min(1, (bleed.bottom - 0.3) * 1.4).toFixed(2) : "0";
  }

  setCameraMode(mode: "iso" | "tps", locked: boolean, targetLocked: boolean): void {
    // With the mouse captured by the camera nobody can press these, so only the isometric view shows them
    this.camBtn.parentElement!.style.display = mode === "tps" && locked ? "none" : "";
    this.camBtn.textContent = mode === "tps" ? "Camera de sus · V" : "Persoana a treia · V";
    this.crosshairEl.style.display = mode === "tps" ? "block" : "none";
    this.crosshairEl.classList.toggle("ph-crosshair--locked", targetLocked);
    this.lockHintEl.style.display = mode === "tps" && !locked ? "block" : "none";
  }

  /** 0 = steady aim, 1 = full sprint: widens the crosshair and lights up the Sprint tile. */
  setAimSway(sway: number): void {
    if (Math.abs(sway - this.lastSway) < 0.03 && (sway > 0) === (this.lastSway > 0)) return;
    this.lastSway = sway;
    this.crosshairEl.style.setProperty("--sway", sway.toFixed(2));
    this.sprintTile.classList.toggle("ph-skill--on", sway > 0.9);
  }

  /** `accent` only decides the tone: reddish ones are bad news. */
  pushToast(message: string, accent = "#ffd166"): void {
    const el = document.createElement("div");
    const bad = /^#ff[4-6]/i.test(accent);
    el.className = bad ? "ph-toast ph-toast--bad" : "ph-toast";
    setInk(el, message, bad ? INK.deep : INK.paper);
    this.toastWrap.appendChild(el);
    while (this.toastWrap.children.length > 3) {
      this.toastWrap.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      el.classList.add("ph-toast--out");
      window.setTimeout(() => el.remove(), 350);
    }, 3200);
  }

  /** Somebody you have not met before: a picture, a name, and what to do about them. Without an argument, the card goes away. */
  introduce(who?: { name: string; answer: string; draw: (canvas: HTMLCanvasElement) => void }): void {
    this.metEl.classList.toggle("ph-met--in", Boolean(who));
    if (!who) return;
    this.metEl.querySelector("b")!.textContent = who.name;
    this.metEl.querySelector("p")!.textContent = who.answer;
    who.draw(this.metEl.querySelector("canvas")!);
  }

  /** Called every frame while the map is open; it is redrawn a few times a second. */
  showMap(state: RunState | null, localId = ""): void {
    const opening = state !== null && this.mapModal.style.display === "none";
    this.mapModal.style.display = state ? "flex" : "none";
    if (!state || (!opening && performance.now() - this.mapDrawnAt < 120)) return;
    this.mapDrawnAt = performance.now();
    if (this.mapCity?.seed !== state.seed) this.mapCity = { seed: state.seed, canvas: drawCity(state.seed, Math.max(1, state.worldPlayerCount)) };
    drawMap(this.mapInk, this.mapCity.canvas, state, localId);
    const { title, text } = mapAdvice(state);
    this.mapModal.querySelector("#ph-map-title")!.textContent = title;
    this.mapModal.querySelector("#ph-map-text")!.textContent = text;
  }

  private updateCompasses(compasses: readonly CompassInfo[]): void {
    const layer = this.compassLayer;
    while (layer.children.length < compasses.length) {
      const el = document.createElement("div");
      el.className = "ph-compass";
      el.innerHTML = '<svg class="ph-compass-arrow" viewBox="0 0 20 20"><path d="M2 3l16 7-16 7 4-7z" /></svg><span class="ph-compass-label"></span>';
      layer.appendChild(el);
    }
    for (let i = 0; i < layer.children.length; i++) {
      const el = layer.children[i] as HTMLElement;
      const c = compasses[i];
      el.style.display = c ? "flex" : "none";
      if (!c) continue;
      el.lastElementChild!.textContent = `${c.label} · ${Math.round(c.distanceMeters)}m`;
      const half = el.offsetWidth / 2 + 8;
      el.style.left = `${Math.round(Math.max(half, Math.min(window.innerWidth - half, c.screenX)))}px`;
      el.style.top = `${Math.round(c.screenY)}px`;
      (el.firstElementChild as SVGElement).style.transform = `rotate(${c.angleRad.toFixed(2)}rad)`;
    }
  }

  /** Name, health and, for Iliescu, where he is in his career. */
  private updateBossBar(state: RunState): void {
    const { bossId, bossKind, bossDefeated, clockTimer } = state.teleporter;
    const boss = bossId !== null ? state.enemies.find((e) => e.id === bossId && e.hp > 0) : undefined;
    const rewinding = clockTimer > 0;
    // Between 1996 and 2000 he is not on the map, but the fight goes on
    const shown = bossId !== null && !bossDefeated && (boss !== undefined || rewinding);
    this.bossPanel.style.display = shown ? "block" : "none";
    if (!shown) {
      this.announcedBoss = ""; // the same seed again deserves the same welcome
      return;
    }

    this.bossNameEl.textContent = ENEMY_ARCHETYPES[bossKind].name;
    const iliescu = bossKind === "iliescu";
    this.bossPanel.classList.toggle("ph-boss-panel--terms", iliescu);
    if (boss) {
      this.bossTerm = boss.bossPhase;
      const share = Math.max(0, boss.hp / boss.maxHp);
      this.bossFill.style.width = `${(share * 100).toFixed(1)}%`;
      this.bossHpText.textContent = `${Math.ceil(share * 100)}%`;
    } else {
      this.bossTerm = 3;
    }

    const headline = `${state.seedLabel}:${state.stage}:${this.bossTerm}:${rewinding}`;
    if (this.announcedBoss !== headline) {
      this.announcedBoss = headline;
      if (!iliescu) this.announce(ENEMY_ARCHETYPES[bossKind].name, BOSS_CAPTION[bossKind] ?? "");
      else {
        const said = rewinding ? REWINDS[boss ? 0 : 1] : TERMS[this.bossTerm - 1]!;
        this.announce(said.title, said.caption);
      }
    }

    const doing = boss && !iliescu ? bossDoing(boss) : null;
    this.bossPhaseEl.style.display = iliescu || doing ? "inline-block" : "none";
    if (doing) this.bossPhaseEl.textContent = doing;
    if (!iliescu) return;
    if (rewinding) {
      const left = state.enemies.filter((e) => e.kind === "clock" && e.hp > 0).length;
      const year = 1996 + Math.min(3, Math.floor((1 - clockTimer / REWIND_SEC) * 4));
      this.bossPhaseEl.textContent = boss ? "dă timpul înapoi" : `în opoziție, ${year}`;
      this.bossHpText.textContent = `${left} ${left === 1 ? "ceas" : "ceasuri"} · ${Math.ceil(clockTimer)} s`;
    } else {
      this.bossPhaseEl.textContent = TERMS[this.bossTerm - 1]!.years;
    }
  }

  /** The order of the court, for as long as it counts, and the frame of the camera that has you. */
  private updateOrders(state: RunState, me: PlayerState): void {
    const { bossId } = state.teleporter;
    const rule = me.status === "alive" ? state.enemies.find((e) => e.id === bossId && e.hp > 0)?.court?.rule : null;
    this.orderEl.style.display = rule ? "flex" : "none";
    if (rule) {
      const [shout, todo, track] = this.orderEl.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
      const now = rule.kind === "freeze" && rule.left <= FREEZE_SEC;
      shout.textContent = `„${ORDERS[rule.kind].shout}”`;
      todo.textContent = now ? "stai!" : ORDERS[rule.kind].todo;
      (track.firstElementChild as HTMLElement).style.width = `${((rule.left / rule.total) * 100).toFixed(1)}%`;
      this.orderEl.classList.toggle("ph-order--now", now);
    }
    this.liveEl.style.display = me.liveTimer > 0 && me.status === "alive" ? "block" : "none";
  }

  /** A flash in the face: white paper for a moment, then the fight comes back. */
  blind(): void {
    this.blindEl.classList.remove("ph-blind--on");
    void this.blindEl.offsetWidth; // restarts the animation
    this.blindEl.classList.add("ph-blind--on");
  }

  /** A headline across the top of the fight, for whoever just walked in. */
  private announce(name: string, caption: string): void {
    const [title, sub] = this.announceEl.children as unknown as [HTMLElement, HTMLElement];
    title.textContent = name;
    sub.textContent = caption;
    this.announceEl.style.display = "none";
    void this.announceEl.offsetWidth; // restarts the animation
    this.announceEl.style.display = "";
    window.clearTimeout(this.announceTimer);
    this.announceTimer = window.setTimeout(() => (this.announceEl.style.display = "none"), 2600);
  }

  /** Stamps a ballot, then lets the pick count: just long enough to see what you chose. */
  private vote(ballots: HTMLElement, index: number, then: () => void): void {
    const ballot = ballots.children[index];
    if (this.voting || !ballot) return;
    this.voting = true;
    ballot.classList.add("ph-voted");
    this.cb.onStamp();
    window.setTimeout(() => {
      this.voting = false;
      then();
    }, VOTE_MS);
  }

  /** Number keys, while the ballot paper is open. */
  voteUpgrade(index: 0 | 1 | 2): void {
    if (this.levelModal.style.display !== "none") this.vote(this.levelCardsEl, index, () => this.cb.onPickCard(index));
  }

  /** Not while a ballot is being stamped: that one is already chosen. */
  offerBribe(): void {
    if (!this.voting) this.cb.onBribe();
  }

  private showBribe(btn: HTMLButtonElement, view: BribeView | null, line: boolean): void {
    btn.style.display = view ? "" : "none";
    if (!view) return;
    const text = line ? view.short : view.text;
    const key = `${view.look}|${view.title}|${text}`;
    if (btn.dataset.key === key) return;
    btn.dataset.key = key;
    btn.className = `ph-bribe ph-bribe--${view.look}${line ? " ph-bribe--line" : ""}`;
    btn.disabled = view.look === "poor" || view.look === "caught";
    btn.innerHTML = inkHtml(`<span class="ph-ballot-nr">4</span><span class="ph-ballot-sign">${view.look === "caught" ? "🚨" : "💸"}</span><b>${view.title}</b><p>${text}</p>`);
  }

  update(
    state: RunState,
    localPlayerId: string,
    compasses: readonly CompassInfo[],
    interactPrompt: string | null,
    session: HudSessionView,
  ): void {
    const p = state.players[localPlayerId];
    if (!p) return;

    const diff = getDifficultyTier(state.elapsed);
    const charDef = CHARACTERS[p.characterId];
    this.stagePill.textContent = state.stage > 3 ? `Etapa ${state.stage}` : `Etapa ${state.stage} din 3`;
    this.biomePill.textContent = areaAt(p.x, p.z).name;
    this.clockEl.textContent = formatClock(state.elapsed);
    const labelSpan = this.diffBadge.querySelector(".ph-diff-label") as HTMLSpanElement;
    labelSpan.textContent = diff.label;

    this.levelEl.textContent = `Nivel ${state.teamLevel}`;
    const xpPct = Math.min(100, (state.teamXp / Math.max(1, state.xpToNext)) * 100);
    this.xpFill.style.width = `${xpPct.toFixed(1)}%`;
    this.goldEl.textContent = String(p.gold);
    this.killsEl.textContent = String(state.totalKills);
    const law = p.law ? LAW_MAP[p.law] : null;
    this.lawEl.style.display = law ? "" : "none";
    if (law) {
      setInk(this.lawEl, `${law.icon} ${law.name}`, INK.paper);
      this.lawEl.title = law.effect;
    }
    this.pardonEl.style.display = p.pardon ? "" : "none";
    setInk(this.pardonEl, "📜 Grațiere", INK.paper);

    // HP & skill cooldowns
    const stats = playerStats(state, p);
    if (this.lastCharacterId !== p.characterId) {
      this.lastCharacterId = p.characterId;
      setInk(this.fireSkillIcon, charDef.primary.icon);
      setInk(this.megaSkillIcon, charDef.special.icon);
      this.megaSkillTile.title = `${charDef.special.name}: E sau click dreapta`;
    }
    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = String(Math.ceil(p.hp));
    setInk(this.hpSpare, `din ${p.maxHp}${p.suspensionsLeft > 0 ? `  ${charDef.trait.icon}×${p.suspensionsLeft}` : ""}`, INK.paper);
    this.vitalsEl.classList.toggle("ph-hurt", p.hitFlashTimer > 0);
    this.vitalsEl.classList.toggle("ph-low", hpPct < 35);

    const view = platformView(p, stats, state.enemies);
    this.platformEl.style.display = view ? "flex" : "none";
    if (view) {
      const def = PLATFORM_MAP[p.platform!];
      setInk(this.platformName, `${def.icon} ${def.name}`, INK.paper);
      this.platformFill.style.width = `${(view.fill * 100).toFixed(0)}%`;
      this.platformText.textContent = view.text;
      this.platformEl.classList.toggle("ph-platform--off", !view.good);
    }

    const megaPct = Math.min(100, (p.megaphoneCooldown / Math.max(0.1, stats.specialCooldown)) * 100);
    this.megaCdFill.style.height = `${megaPct.toFixed(1)}%`;
    this.megaCdText.textContent = p.megaphoneCooldown > 0.05 ? `${p.megaphoneCooldown.toFixed(1)} s` : charDef.special.shortLabel;

    const dashPct = Math.min(100, (p.dashCooldown / Math.max(0.1, stats.dashCooldown)) * 100);
    this.dashCdFill.style.height = `${dashPct.toFixed(1)}%`;
    this.dashCdText.textContent = p.dashCooldown > 0.05 ? `${p.dashCooldown.toFixed(1)} s` : "Dodge";

    // Boss HP & Teleporter charge
    this.updateBossBar(state);
    this.updateOrders(state, p);

    // Before activation the same bar shows the objective that unseals the Teleporter
    const tp = state.teleporter;
    this.tpBarWrap.style.display = "block";
    if (tp.activated) {
      const pct = Math.round(tp.charge * 100);
      this.tpLabel.textContent = tp.bossDefeated ? "Se numără ultimele voturi" : "Se numără voturile";
      this.tpFill.style.width = `${pct}%`;
      this.tpText.textContent = `${pct}%`;
    } else if (state.config.rehearsal) {
      this.tpLabel.textContent = `Probă: ${ENEMY_ARCHETYPES[state.config.rehearsal].name}`;
      this.tpFill.style.width = "100%";
      this.tpText.textContent = "Esc, când te-ai lămurit";
    } else if (!tp.chosen) {
      const only = state.open.length === 1 ? STATIONS[state.open[0]!] : null;
      this.tpLabel.textContent = only ? `Mergi ${only.at.replace(/^în |^la /, "la ")}` : "Alege un cartier";
      this.tpFill.style.width = "0%";
      const here = nearestStation(state.open, p.x, p.z);
      const inside = distanceTo(here, p.x, p.z) <= DISTRICT_RADIUS;
      this.tpText.textContent = only ? "" : inside ? `${STATIONS[here].short}: te înscrii la urnă` : state.open.map((id) => STATIONS[id].short).join(" · ");
    } else {
      this.tpLabel.textContent = OBJECTIVE_LABEL[tp.objective];
      this.tpFill.style.width = `${Math.min(100, (tp.progress / Math.max(1, tp.needed)) * 100).toFixed(1)}%`;
      const unit = tp.objective === "conference" ? " s" : "";
      this.tpText.textContent =
        tp.progress >= tp.needed ? "Gata, mergi la secția de votare" : `${Math.floor(tp.progress)} din ${tp.needed}${unit}`;
    }

    const onAir = state.news !== null && state.news.remaining > 0 && state.phase === "playing" ? state.news : null;
    this.newsEl.style.display = onAir ? "flex" : "none";
    if (onAir) {
      const def = NEWS[onAir.kind];
      setInk(this.newsText, `${def.icon} ${def.title}: ${def.effect}`);
      this.newsTime.textContent = `${Math.ceil(onAir.remaining)} s`;
    }

    this.updateCompasses(state.phase === "playing" ? compasses : []);

    // Contextual [F] prompt
    if (interactPrompt && state.phase === "playing") {
      this.promptEl.style.display = "block";
      this.promptEl.innerHTML = interactPrompt.replace(/^\[F\] /, "<kbd>F</kbd> ");
    } else {
      this.promptEl.style.display = "none";
    }

    // Everything you carry: weapons, passives, Duos, promises. A row of ticks shows the level, so no text to read
    const ownedEntries = (Object.entries(p.items) as [ItemId, number][]).filter(([, n]) => n > 0);
    const weapons = ownedEntries.filter(([id]) => ITEM_MAP[id].category === "weapon");
    const passives = ownedEntries.filter(([id]) => ITEM_MAP[id].category === "passive");
    const itemSig = `${ownedEntries.map(([k, n]) => `${k}:${n}`).join(",")}|${p.synergies.join(",")}|${state.promises.join(",")}`;
    if (itemSig !== this.lastItemsSignature) {
      this.lastItemsSignature = itemSig;
      this.itemsBar.textContent = "";
      const group = (label: string): HTMLDivElement => {
        const grp = document.createElement("div");
        grp.className = "ph-slot-group";
        grp.title = label;
        this.itemsBar.appendChild(grp);
        return grp;
      };
      const chip = (into: HTMLElement, icon: string, title: string, level?: number): HTMLElement => {
        const el = document.createElement("div");
        el.className = `ph-chip${level !== undefined && level >= EVOLVED_LEVEL ? " ph-chip--evo" : ""}`;
        el.title = title;
        const sign = document.createElement("span");
        setInk(sign, icon);
        el.appendChild(sign);
        if (level !== undefined) {
          const ticks = document.createElement("i");
          ticks.style.setProperty("--n", String(Math.min(level, MAX_ITEM_LEVEL)));
          el.appendChild(ticks);
        }
        into.appendChild(el);
        return el;
      };
      const slots = (label: string, entries: [ItemId, number][], max: number): void => {
        const grp = group(`${label}: ${entries.length} din ${max}`);
        for (const [id, lv] of entries) {
          const def = ITEM_MAP[id];
          const evo = lv >= EVOLVED_LEVEL ? EVOLUTIONS[id] : undefined;
          const { summary } = describeLevel(id, lv);
          chip(grp, evo ? evo.icon : def.icon, evo ? `${evo.name}: ${summary}` : `${def.name}, nivel ${lv} din ${MAX_ITEM_LEVEL}: ${summary}`, lv);
        }
        for (let i = entries.length; i < max; i++) grp.appendChild(document.createElement("div")).className = "ph-chip ph-chip--free";
      };
      slots("Arme", weapons, MAX_WEAPON_SLOTS);
      slots("Pasive", passives, MAX_PASSIVE_SLOTS);
      if (p.synergies.length > 0) {
        const grp = group("Duo");
        for (const id of p.synergies) chip(grp, SYNERGY_MAP[id].icon, `Duo, ${SYNERGY_MAP[id].name}: ${SYNERGY_MAP[id].description}`).classList.add("ph-chip--duo");
      }
      if (state.promises.length > 0) {
        const grp = group("Promisiuni");
        for (const id of state.promises) chip(grp, PROMISE_MAP[id].icon, `${PROMISE_MAP[id].name} ${PROMISE_MAP[id].good}, dar: ${PROMISE_MAP[id].bad}`).classList.add("ph-chip--promise");
      }
    }

    // The rest of the coalition: who they are and how much life they have left
    const allies = session.mode === "coop" ? state.playerOrder.flatMap((id) => (id !== localPlayerId && state.players[id] ? [state.players[id]!] : [])) : [];
    const alliesSig = allies.map((a) => `${a.id}:${a.name}:${a.characterId}`).join("|");
    if (alliesSig !== this.lastAlliesSignature) {
      this.lastAlliesSignature = alliesSig;
      this.alliesEl.replaceChildren(
        ...allies.map((a) => {
          const row = document.createElement("div");
          row.className = "ph-ally";
          row.style.setProperty("--slot", a.accentColor);
          const name = document.createElement("span");
          name.textContent = a.name;
          const bar = document.createElement("i");
          row.append(name, bar);
          return row;
        }),
      );
    }
    allies.forEach((a, i) => {
      const row = this.alliesEl.children[i] as HTMLElement;
      row.classList.toggle("ph-ally--down", a.status === "downed");
      row.style.setProperty("--hp", `${Math.max(0, Math.min(100, (a.hp / Math.max(1, a.maxHp)) * 100)).toFixed(0)}%`);
    });

    // Downed-ally off-screen indicators (up to 3, rendered strictly via textContent)
    for (let i = 0; i < this.downedPills.length; i++) {
      const pill = this.downedPills[i]!;
      const ally = state.phase === "playing" ? session.downedAllies[i] : undefined;
      if (ally) {
        pill.style.display = "flex";
        pill.style.left = `${Math.round(ally.screenX)}px`;
        pill.style.top = `${Math.round(ally.screenY)}px`;
        pill.style.setProperty("--slot", ally.accentColor);
        pill.textContent = `${ally.name} a căzut · ${Math.round(ally.distanceMeters)} m`;
      } else {
        pill.style.display = "none";
      }
    }

    // Local player downed banner in Co-op
    if (session.mode === "coop" && state.phase === "playing" && p.status === "downed") {
      const pct = Math.max(0, Math.min(100, Math.round((p.reviveProgress / REVIVE_DURATION) * 100)));
      this.downedBanner.style.display = "flex";
      this.downedBannerText.textContent = `Ai căzut! Cineva din coaliție trebuie să stea lângă tine (${pct}%)`;
      this.downedBannerFill.style.width = `${pct}%`;
    } else {
      this.downedBanner.style.display = "none";
    }

    // Level-up modal (Solo blocking) vs bottom strip (Co-op non-blocking)
    const pending = p.pendingLevelUps[0];
    const choiceKey = (c: UpgradeChoice) =>
      c.kind === "item" ? `i:${c.itemId}:${p.items[c.itemId] ?? 0}:${c.levels ?? 1}` : c.kind === "evolve" ? `e:${c.itemId}` : c.kind === "reserve" ? "r" : JSON.stringify(c);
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
          btn.className = `ph-ballot ph-ballot--small${choice.kind === "evolve" ? " ph-ballot--evo" : ""}`;
          const card = choice.kind === "reserve" ? RESERVE_CARD : describeCard(p, choice);
          const text = card.short ?? [card.levels, card.hint, card.summary].filter(Boolean).join(" · ");
          btn.innerHTML = inkHtml(`<span class="ph-ballot-nr">${idx + 1}</span><span class="ph-ballot-sign">${card.icon}</span><b>${card.name}</b><p>${text}</p>`);
          btn.addEventListener("click", () => this.cb.onPickCard(idx as 0 | 1 | 2));
          this.coopLevelStrip.appendChild(btn);
        });
        if (p.pendingLevelUps.length > 1) {
          const q = document.createElement("span");
          q.className = "ph-coop-queue";
          q.textContent = `încă ${p.pendingLevelUps.length - 1}`;
          this.coopLevelStrip.appendChild(q);
        }
      }
      this.showBribe(this.coopBribeBtn, bribeView(p), true);
    } else {
      this.coopLevelStrip.style.display = this.coopBribeBtn.style.display = "none";
      this.lastCoopLevelSignature = "";
    }

    if (session.mode === "solo" && state.phase === "levelup" && session.cards !== false && pending && pending.length > 0) {
      this.levelModal.style.display = "flex";
      if (pendingSig !== this.lastLevelSignature) {
        this.lastLevelSignature = pendingSig;
        const paper = BALLOT_PAPERS[pending[0]!.kind] ?? {
          eyebrow: isChestHand(pending) ? "Din cufăr: fiecare valorează două niveluri" : `Nivelul ${state.teamLevel}: alege unul`,
          title: "Buletin de vot",
          stamp: "Votat",
        };
        this.levelModal.querySelector("#ph-level-eyebrow")!.textContent = paper.eyebrow;
        this.levelModal.querySelector("#ph-level-title")!.textContent = paper.title;
        this.levelCardsEl.replaceChildren(
          ...pending.map((choice, idx) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `ph-ballot${choice.kind === "evolve" ? " ph-ballot--evo" : ""}`;
            btn.innerHTML = ballotHtml(choice.kind === "reserve" ? RESERVE_CARD : describeCard(p, choice), idx + 1, paper.stamp);
            btn.addEventListener("click", () => this.vote(this.levelCardsEl, idx, () => this.cb.onPickCard(idx as 0 | 1 | 2)));
            return btn;
          }),
        );
        this.levelCardsEl.classList.toggle("ph-ballots--again", p.insisted > 0);
      }
      this.showBribe(this.bribeBtn, bribeView(p), false);
    } else {
      this.levelModal.style.display = "none";
      this.lastLevelSignature = "";
    }

    // Pause modal (Solo frozen vs Co-op live)
    const pauseView = resolvePauseView(session, state.phase);
    this.hudLayer.classList.toggle("ph-hud--away", pauseView.visible || (state.phase !== "playing" && state.phase !== "paused"));
    this.pauseModal.style.display = pauseView.visible ? "flex" : "none";
    if (pauseView.visible) {
      this.pauseTitle.textContent = pauseView.title;
      this.pauseSeed.textContent = `Seed ${state.seedLabel}`;
      this.pauseLiveBadge.style.display = pauseView.showLiveBadge ? "" : "none";
      this.pauseSameBtn.style.display = pauseView.isCoop ? "none" : "";
      this.pauseNewBtn.style.display = pauseView.isCoop ? "none" : "";
      this.pauseMenuBtn.style.display = pauseView.isCoop ? "none" : "";
      this.pauseLeaveBtn.style.display = pauseView.isCoop ? "" : "none";
    }

    // Stage Clear modal (re-evaluates host controls every frame for mid-modal host transfer)
    const hostCtrl = resolveHostControls(session.mode, session.isHost, state.phase);
    const isCoop = session.mode === "coop";
    if (state.phase === "stageclear" && session.curtain !== false) {
      this.stageModal.style.display = "flex";
      const next = stationsFor(state.baseSeedLabel, state.stage + 1, (state.stage + 1) % 3 === 1 ? [] : [...state.voted, state.teleporter.station]).map((id) => STATIONS[id]);
      const promising = state.promiseOffer.length > 0;
      this.stageTitle.textContent = `Etapa ${state.stage}, câștigată!`;
      const where =
        next.length === 1
          ? `Urmează ${next[0]!.name}, cu ${ENEMY_ARCHETYPES[next[0]!.boss].name}.`
          : `Mai sunt deschise: ${next.map((s) => `${s.name} (${ENEMY_ARCHETYPES[s.boss].name})`).join(", ")}.`;
      this.stageSubtitle.textContent = `${where} Primești toată viața, 40 de aur și un upgrade.${
        promising ? " Le promiți ceva alegătorilor? Ține până la finalul partidei." : ""
      }`;
      this.renderPromises(state.promiseOffer, hostCtrl.canAct);
      this.stageNextBtn.textContent = promising ? "Nu promit nimic" : `Spre etapa ${state.stage + 1}`;
      this.stageNextBtn.disabled = !hostCtrl.canAct;
      this.stageNextBtn.style.display = hostCtrl.canAct ? "" : "none";
      this.stageLobbyBtn.style.display = hostCtrl.showReturnLobby ? "" : "none";
      this.stageWaitEl.style.display = hostCtrl.showWaiting ? "" : "none";
      this.stageMenuBtn.style.display = isCoop ? "none" : "";
      this.stageLeaveBtn.style.display = isCoop ? "" : "none";
    } else {
      this.stageModal.style.display = "none";
      this.lastPromiseSignature = "";
    }

    // The end of a run: the front page, and the way back into another one
    if ((state.phase === "victory" || state.phase === "defeat") && session.curtain !== false) {
      this.endModal.style.display = "flex";
      const win = state.phase === "victory";
      const endSig = `${state.phase}:${state.stage}:${window.innerWidth}`;
      if (endSig !== this.lastEndSignature) {
        this.lastEndSignature = endSig;
        this.endLoopBtn.textContent = `Mai departe, etapa ${state.stage + 1}`;
        drawGazette(
          this.gazette,
          {
            won: win,
            characterId: p.characterId,
            platform: p.platform,
            killer: p.hurtBy,
            damageBy: p.damageBy,
            items: p.items,
            stage: state.stage,
            seconds: state.elapsed,
            level: state.teamLevel,
            kills: state.totalKills,
            difficulty: diff.label.toLowerCase(),
            seed: state.seedLabel,
            date: new Date().toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric" }),
          },
          this.printer,
          session.photo ?? null,
        );
      }
      // Update host controls every frame so mid-modal host disconnect enables the new host
      this.endLoopBtn.style.display = win && hostCtrl.canAct ? "" : "none";
      this.endNewBtn.style.display = hostCtrl.canAct ? "" : "none";
      this.endSameBtn.style.display = hostCtrl.canAct ? "" : "none";
      this.endLobbyBtn.style.display = hostCtrl.showReturnLobby ? "" : "none";
      this.endWaitEl.style.display = hostCtrl.showWaiting ? "" : "none";
      this.endMenuBtn.style.display = isCoop ? "none" : "";
      this.endLeaveBtn.style.display = isCoop ? "" : "none";
    } else {
      this.endModal.style.display = "none";
      this.lastEndSignature = "";
    }
  }

  /** Guests see the offer too, so the team can talk it over; only the host can pick. */
  private renderPromises(offer: readonly PromiseId[], canPick: boolean): void {
    const sig = `${offer.join(",")}|${canPick}`;
    if (sig === this.lastPromiseSignature) return;
    this.lastPromiseSignature = sig;
    this.stagePromisesEl.replaceChildren(
      ...offer.map((id, idx) => {
        const def = PROMISE_MAP[id];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ph-ballot";
        btn.disabled = !canPick;
        btn.innerHTML = inkHtml(`
          <span class="ph-ballot-sign">${def.icon}</span>
          <b>${def.name}</b>
          <p class="ph-good">▲ ${def.good}</p>
          <p class="ph-bad"><span>Cu litere mici:</span> ${def.bad}</p>
          <span class="ph-stamp">Promis</span>
        `);
        btn.addEventListener("click", () => this.vote(this.stagePromisesEl, idx, () => this.cb.onAdvanceStage(id)));
        return btn;
      }),
    );
  }

  /** Shows today's best on the end screen; null hides it (any other seed). */
  setDailyResult(text: string | null): void {
    this.endDailyEl.style.display = text === null ? "none" : "flex";
    this.endDailyEl.querySelector("span")!.textContent = text ?? "";
  }
}
