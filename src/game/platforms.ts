import { createRng, hashChunk } from "./prng";
import type { PlatformId, PlayerState } from "./types";

export interface PlatformDef {
  id: PlatformId;
  name: string;
  icon: string;
  accent: string;
  /** The whole play style in one order. */
  play: string;
  good: string;
  bad: string;
  /** Both sides in one glance, for the co-op strip where the fight never stops. */
  short: string;
}

/** Team level at which every player picks the platform they keep for the whole run. */
export const PLATFORM_LEVEL = 3;

/** Electoral platforms: each one pays for a different way of playing and punishes its opposite. */
export const PLATFORMS: readonly PlatformDef[] = [
  {
    id: "fugar",
    name: "Fugarul",
    icon: "🏃",
    accent: "#4cc9f0",
    play: "Aleargă printre ei, la un pas distanță!",
    good: "Fiecare inamic pe lângă care treci te încarcă: până la damage ×1.8 și o dâră care arde",
    bad: "Dacă stai sau doar fugi, dai 30% damage; loviturile te dor cu 50% mai tare",
    short: "Alergi pe lângă ei: până la ×1.8. Stai sau fugi: ×0.3",
  },
  {
    id: "baricada",
    name: "Baricada",
    icon: "🧱",
    accent: "#ff9f43",
    play: "Alege-ți locul și ține-l!",
    good: "Proptit: damage ×2.5, încasezi cu 60% mai puțin, te refaci și împingi hoarda. Un pas scurt nu te dezgroapă",
    bad: "Dacă fugi, dai doar 50% damage",
    short: "Stai proptit: ×2.5 și scut. Dacă fugi: ×0.5",
  },
  {
    id: "baie",
    name: "Baia de mulțime",
    icon: "🤝",
    accent: "#ff5c7a",
    play: "Intră în hoardă!",
    good: "De aproape: damage ×1.9, iar cine cade lângă tine te vindecă",
    bad: "De la distanță dai doar 35% damage",
    short: "Lipit de ei: ×1.9 și te vindeci. De departe: ×0.35",
  },
  {
    id: "tribun",
    name: "Tribunul",
    icon: "📢",
    accent: "#c77dff",
    play: "Strânge-i grămadă, apoi dă-i cu Speciala!",
    good: "Speciala lovește uriaș, mai tare cu fiecare inamic prins; loviturile o reîncarcă",
    bad: "Restul armelor dau doar 40% damage",
    short: "Speciala în grămadă: uriașă. Restul armelor: ×0.4",
  },
] as const;

export const PLATFORM_MAP: Record<PlatformId, PlatformDef> = Object.fromEntries(PLATFORMS.map((p) => [p.id, p])) as Record<
  PlatformId,
  PlatformDef
>;

/** Three platforms to pick from. They depend only on the seed and slot, so a daily seed offers everyone the same ones. */
export function rollPlatformOffer(baseSeed: number, slot: number): PlatformId[] {
  const rng = createRng(hashChunk(baseSeed, slot, 0, 4242));
  const pool = PLATFORMS.map((p) => p.id);
  const out: PlatformId[] = [];
  while (out.length < 3) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
  return out;
}

export const FUGAR_SPEED_MULT = 1.08;
/** Fugarul charges up by running past enemies this close (measured to their edge). */
export const FUGAR_GRAZE_RADIUS = 2.8;
export const BARICADA_SHOVE_RADIUS = 7;
export const BARICADA_SHOVE_EVERY = 1.6;
/** HP per second while firmly planted. */
export const BARICADA_REGEN = 3;
/** Measured to the edge of the enemy: full power up close, fading out to the far value. */
export const BAIE_NEAR = 4;
const BAIE_FAR = 8.5;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Advances the 0..1 style meter: momentum for Fugarul, how firmly planted for Baricada.
 * `grazed` = enemies within FUGAR_GRAZE_RADIUS right now. A Dodge keeps both meters alive, so it is the way to cut
 * through a gap or to change position.
 */
export function stepPlatformMeter(
  platform: PlatformId | null,
  meter: number,
  speed: number,
  topSpeed: number,
  dashing: boolean,
  grazed: number,
  dt: number,
): number {
  if (platform === "fugar") {
    if (!dashing && speed < topSpeed * 0.7) return Math.max(0, meter - dt * 1.5);
    return clamp01(meter + dt * (Math.min(3, grazed) * 1.3 - 0.18));
  }
  if (platform === "baricada") {
    if (dashing) return meter;
    // A side step out of a red circle costs a little, not everything
    return speed < 0.5 ? Math.min(1, meter + dt / 0.6) : Math.max(0, meter - dt * 1.1);
  }
  return 0;
}

/** Multiplier for damage dealt to an enemy whose edge is `distance` away. */
export function platformDamageMult(p: Pick<PlayerState, "platform" | "platformMeter">, distance: number, fromSpecial: boolean): number {
  switch (p.platform) {
    case "fugar":
      return lerp(0.3, 1.8, p.platformMeter);
    case "baricada":
      return lerp(0.5, 2.5, p.platformMeter);
    case "baie":
      return lerp(1.9, 0.35, clamp01((distance - BAIE_NEAR) / (BAIE_FAR - BAIE_NEAR)));
    case "tribun":
      return fromSpecial ? 1 : 0.4;
    default:
      return 1;
  }
}

/** Tribunul's Special grows with the crowd it catches: worth waiting for, but not forever (caps at 16 enemies). */
export function tribunSpecialMult(caught: number): number {
  return 3.6 * (1 + 0.1 * Math.min(15, Math.max(0, caught - 1)));
}

/** Multiplier for damage taken. */
export function platformArmor(p: Pick<PlayerState, "platform" | "platformMeter">): number {
  if (p.platform === "baricada") return lerp(1, 0.4, p.platformMeter);
  if (p.platform === "fugar") return 1.5;
  return p.platform === "baie" ? 0.85 : 1;
}
