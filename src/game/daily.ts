import { CHARACTERS } from "./characters";
import type { SettingsStorage } from "./settings";
import { PLATFORM_MAP } from "./platforms";
import type { CharacterId, PlatformId } from "./types";

export const DAILY_STORAGE_KEY = "ph_daily_v1";
const PREFIX = "zi-";

export interface DailyResult {
  characterId: CharacterId;
  platform: PlatformId | null;
  won: boolean;
  stage: number;
  seconds: number;
  level: number;
  kills: number;
}

export interface DailyBest {
  seed: string;
  won: boolean;
  stage: number;
  seconds: number;
}

/** Same seed for everyone on the same Romanian calendar day, e.g. "zi-2026-12-23". */
export function dailySeed(now: Date = new Date()): string {
  return PREFIX + new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bucharest" }).format(now);
}

export function isDailySeed(seedLabel: string): boolean {
  return /^zi-\d{4}-\d{2}-\d{2}$/.test(seedLabel);
}

/** A win beats any loss; between wins the faster one counts, between losses the one that got further. */
export function isBetter(next: Omit<DailyBest, "seed">, best: Omit<DailyBest, "seed">): boolean {
  if (next.won !== best.won) return next.won;
  if (next.won) return next.seconds < best.seconds;
  return next.stage !== best.stage ? next.stage > best.stage : next.seconds > best.seconds;
}

function readBest(store: SettingsStorage, seed: string): DailyBest | null {
  try {
    const raw = JSON.parse(store.getItem(DAILY_STORAGE_KEY) ?? "null") as Partial<DailyBest> | null;
    if (!raw || raw.seed !== seed || typeof raw.seconds !== "number" || typeof raw.stage !== "number") return null;
    return { seed, won: raw.won === true, stage: raw.stage, seconds: raw.seconds };
  } catch {
    return null;
  }
}

/** Saves the run if it beats today's best and returns the best to show (older days are forgotten). */
export function recordDaily(seed: string, result: DailyResult, store: SettingsStorage | null): { best: DailyBest; isRecord: boolean } {
  const next: DailyBest = { seed, won: result.won, stage: result.stage, seconds: Math.round(result.seconds) };
  const best = store ? readBest(store, seed) : null;
  if (best && !isBetter(next, best)) return { best, isRecord: false };
  try {
    store?.setItem(DAILY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode or a full storage: the run still counts on screen
  }
  return { best: next, isRecord: true };
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function describeBest(best: Omit<DailyBest, "seed">): string {
  return best.won ? `victorie în ${clock(best.seconds)}` : `etapa ${best.stage}, ${clock(best.seconds)}`;
}

/** Plain text to paste in a chat, so friends can compare the same map. */
export function formatDailyResult(seed: string, r: DailyResult): string {
  const [, , month, day] = seed.split("-");
  const char = CHARACTERS[r.characterId];
  const outcome = r.won ? `🏆 Victorie în ${clock(r.seconds)}` : `💀 Căzut în etapa ${r.stage}, la ${clock(r.seconds)}`;
  return `Politicians Heaven · seed-ul zilei ${day}.${month}\n${char.icon} ${char.name}${r.platform ? ` · ${PLATFORM_MAP[r.platform].icon} ${PLATFORM_MAP[r.platform].name}` : ""}\n${outcome} · nivel ${r.level} · ${r.kills} inamici`;
}
