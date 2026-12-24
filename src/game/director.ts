import { resolveCircleWorld } from "./collision";
import { randRange } from "./prng";
import type { Collider, DifficultyTierId, EnemyKind, ObjectiveKind } from "./types";

export const MAX_LIVE_ENEMIES = 120;
export const HANDCUFF_FUSE_DURATION = 0.52;

export function isBossKind(kind: EnemyKind): boolean {
  return kind === "mediaBoss" || kind === "justiceBoss" || kind === "influencer" || kind === "smecher" || kind === "iliescu";
}

/** Bosses, and what belongs to them, are not thrown around or stunned like the horde. */
export function standsFirm(kind: EnemyKind): boolean {
  return isBossKind(kind) || kind === "clone" || kind === "clock";
}

/** The second boss of a run has to last longer than the first, whoever it is. */
export function bossHpForStage(stage: number): number {
  return Math.max(1, Math.floor(stage)) % 3 === 2 ? 1.9 : 1;
}

export function getStageMultipliers(stage: number): { hpMult: number; spawnMult: number; dmgMult: number } {
  const delta = Math.max(0, Math.floor(stage) - 1);
  return {
    hpMult: 1 + 0.5 * delta,
    spawnMult: 1 + 0.14 * delta,
    dmgMult: 1 + 0.3 * delta,
  };
}

/** How much of its objective a polling station asks for before it opens; the second district of a cycle asks for more. */
export function objectiveNeeded(objective: ObjectiveKind, stage: number, playerCount: number): number {
  const s = Math.max(1, Math.floor(stage));
  const cycle = Math.floor((s - 1) / 3);
  const late = s % 3 === 2 ? 1 : 0;
  const crowd = playerCount >= 3 ? 1 : 0;
  switch (objective) {
    case "signatures":
      return Math.round(Math.min(200, 100 + 30 * late + 60 * cycle) * getCoopMultipliers(playerCount).spawnMult);
    case "conference":
      return Math.min(80, 45 + 10 * late + 10 * cycle);
    case "files":
      return Math.min(8, 5 + late + crowd + cycle);
    case "thieves":
      return Math.min(14, 6 + 2 * late + 2 * (Math.max(1, Math.min(4, playerCount)) - 1) + cycle);
    case "editors":
      return Math.min(6, 4 + cycle + crowd);
  }
}

export interface EnemyArchetype {
  kind: EnemyKind;
  name: string;
  baseHp: number;
  speed: number;
  damage: number;
  radius: number;
  scale: number;
  xpValue: number;
  goldValue: number;
  knockbackResist: number;
  ignoreLow: boolean;
  /** How fast it can change direction (1/s): low values overshoot when you juke. */
  turnRate: number;
}

export const ENEMY_ARCHETYPES: Record<EnemyKind, EnemyArchetype> = {
  reporter: {
    kind: "reporter",
    name: "Reporter de Teren",
    baseHp: 34,
    speed: 5.3,
    damage: 13,
    radius: 0.72,
    scale: 0.92,
    xpValue: 10,
    goldValue: 3,
    knockbackResist: 0,
    ignoreLow: false,
    turnRate: 5,
  },
  paparazzi: {
    kind: "paparazzi",
    name: "Paparazzi",
    baseHp: 26,
    speed: 7.3,
    damage: 11,
    radius: 0.62,
    scale: 0.84,
    xpValue: 14,
    goldValue: 4,
    knockbackResist: 0,
    ignoreLow: false,
    turnRate: 2.4,
  },
  anchor: {
    kind: "anchor",
    name: "Moderator TV",
    baseHp: 100,
    speed: 3.6,
    damage: 28,
    radius: 1.05,
    scale: 1.28,
    xpValue: 36,
    goldValue: 12,
    knockbackResist: 0.5,
    ignoreLow: false,
    turnRate: 3,
  },
  cameraman: {
    kind: "cameraman",
    name: "Cameraman TV",
    baseHp: 74,
    speed: 4.0,
    damage: 16,
    radius: 0.85,
    scale: 1.02,
    xpValue: 26,
    goldValue: 9,
    knockbackResist: 0.15,
    ignoreLow: false,
    turnRate: 5,
  },
  editor: {
    kind: "editor",
    name: "Redactor-Șef",
    baseHp: 480,
    speed: 4.1,
    damage: 23,
    radius: 1.25,
    scale: 1.6,
    xpValue: 115,
    goldValue: 45,
    knockbackResist: 0.65,
    ignoreLow: false,
    turnRate: 3,
  },
  handcuff: {
    kind: "handcuff",
    name: "Cătușe cu Aripi",
    baseHp: 42,
    speed: 6.4,
    damage: 28,
    radius: 0.68,
    scale: 1.0,
    xpValue: 28,
    goldValue: 10,
    knockbackResist: 0.1,
    ignoreLow: true,
    turnRate: 2.8,
  },
  bear: {
    kind: "bear",
    name: "Urs Carpatin",
    baseHp: 185,
    speed: 6.2,
    damage: 20,
    radius: 0.95,
    scale: 1.25,
    xpValue: 45,
    goldValue: 22,
    knockbackResist: 0.55,
    ignoreLow: false,
    turnRate: 2.6,
  },
  mediaBoss: {
    kind: "mediaBoss",
    name: "Carul de Reportaj",
    baseHp: 3500,
    speed: 4.8,
    damage: 24,
    radius: 1.45,
    scale: 2.3,
    xpValue: 320,
    goldValue: 125,
    knockbackResist: 0.8,
    ignoreLow: true,
    turnRate: 99,
  },
  justiceBoss: {
    kind: "justiceBoss",
    name: "Instanța Supremă",
    baseHp: 3400,
    speed: 4.6,
    damage: 28,
    radius: 1.45,
    scale: 2.5,
    xpValue: 380,
    goldValue: 145,
    knockbackResist: 0.8,
    ignoreLow: true,
    turnRate: 99,
  },
  influencer: {
    kind: "influencer",
    name: "Influencerul",
    baseHp: 3600,
    speed: 5.2,
    damage: 20,
    radius: 1.0,
    scale: 1.75,
    xpValue: 320,
    goldValue: 125,
    knockbackResist: 1,
    ignoreLow: true,
    turnRate: 99,
  },
  troll: {
    kind: "troll",
    name: "Postac",
    baseHp: 60,
    speed: 4.4,
    damage: 6,
    radius: 0.7,
    scale: 0.94,
    xpValue: 34,
    goldValue: 14,
    knockbackResist: 0,
    ignoreLow: false,
    turnRate: 4,
  },
  bot: {
    kind: "bot",
    name: "Bot de TikTok",
    baseHp: 9,
    speed: 5.0,
    damage: 6,
    radius: 0.5,
    scale: 0.85,
    xpValue: 4,
    goldValue: 1,
    knockbackResist: 0,
    ignoreLow: false,
    turnRate: 14,
  },
  masked: {
    kind: "masked",
    name: "Mascat",
    baseHp: 78,
    speed: 4.6,
    damage: 22,
    radius: 0.76,
    scale: 1.06,
    xpValue: 26,
    goldValue: 9,
    knockbackResist: 0.55,
    ignoreLow: false,
    turnRate: 6,
  },
  // Nobody can hit her
  voter: {
    kind: "voter",
    name: "Pensionara cu găleata",
    // Only what she is worth in a fight on your side
    baseHp: 90,
    speed: 3.6,
    damage: 20,
    radius: 0.8,
    scale: 0.96,
    xpValue: 0,
    goldValue: 0,
    knockbackResist: 1,
    ignoreLow: false,
    turnRate: 8,
  },
  turncoat: {
    kind: "turncoat",
    name: "Traseist",
    baseHp: 84,
    speed: 5.2,
    damage: 15,
    radius: 0.72,
    scale: 1.0,
    xpValue: 24,
    goldValue: 9,
    knockbackResist: 0.1,
    ignoreLow: false,
    turnRate: 5,
  },
  agent: {
    kind: "agent",
    name: "Băiat cu ochi albaștri",
    baseHp: 70,
    speed: 7.6,
    damage: 24,
    radius: 0.7,
    scale: 1.04,
    xpValue: 32,
    goldValue: 12,
    knockbackResist: 0.1,
    ignoreLow: false,
    turnRate: 7,
  },
  // Its health and size come from the real one (see shuffle in bosses.ts)
  clone: {
    kind: "clone",
    name: "Cont fals",
    baseHp: 100,
    speed: 5.2,
    damage: 14,
    radius: 1.0,
    scale: 1.75,
    xpValue: 14,
    goldValue: 4,
    knockbackResist: 1,
    ignoreLow: true,
    turnRate: 99,
  },
  smecher: {
    kind: "smecher",
    name: "Șmecherul din Berceni",
    baseHp: 4000,
    speed: 5.6,
    damage: 26,
    radius: 1.45,
    scale: 1.7,
    xpValue: 320,
    goldValue: 160,
    knockbackResist: 1,
    ignoreLow: true,
    turnRate: 99,
  },
  cocalar: {
    kind: "cocalar",
    name: "Cocalar",
    baseHp: 40,
    speed: 6.2,
    damage: 8,
    radius: 0.68,
    scale: 0.96,
    xpValue: 14,
    goldValue: 6,
    knockbackResist: 0,
    ignoreLow: false,
    turnRate: 4,
  },
  iliescu: {
    kind: "iliescu",
    name: "Ion Iliescu",
    baseHp: 14400,
    speed: 4.5,
    damage: 32,
    radius: 1.35,
    scale: 2.4,
    xpValue: 650,
    goldValue: 260,
    knockbackResist: 0.85,
    ignoreLow: true,
    turnRate: 99,
  },
  // Its health is a share of Iliescu's (see endTerm in bosses.ts)
  clock: {
    kind: "clock",
    name: "Ceas",
    baseHp: 100,
    speed: 0,
    damage: 0,
    radius: 1.0,
    scale: 1,
    xpValue: 16,
    goldValue: 6,
    knockbackResist: 1,
    ignoreLow: true,
    turnRate: 99,
  },
};

export interface DifficultyTier {
  id: DifficultyTierId;
  label: string;
  color: string;
  hpScale: number;
  /** Late enemies run faster and hit harder, so stalling is never safe. */
  speedScale: number;
  dmgScale: number;
  spawnsPerSec: number;
}

/**
 * How much everything that hits a player hurts. This is the dial for how deadly the game is.
 */
export const ENEMY_DAMAGE = 2.35;

export const DISASTER_AT_MIN = 12;

export function getDifficultyTier(elapsedSec: number): DifficultyTier {
  const minutes = Math.max(0, elapsedSec / 60);
  const hpScale = 1 + 0.72 * minutes + 0.22 * minutes * minutes;
  // From DISASTER_AT_MIN nobody can outrun the horde for long: a run ends by minute 20, one way or the other
  const speedScale = Math.min(3, 1 + 0.06 * minutes + 0.12 * Math.max(0, minutes - DISASTER_AT_MIN));
  const dmgScale = 1 + 0.12 * minutes + 0.3 * Math.max(0, minutes - DISASTER_AT_MIN);
  const spawnsPerSec = 1.1 + minutes * 0.52;

  if (elapsedSec < 75) {
    return { id: "usor", label: "UȘOR", color: "#52d17a", hpScale, speedScale, dmgScale, spawnsPerSec };
  }
  if (elapsedSec < 150) {
    return { id: "mediu", label: "MEDIU", color: "#ffd166", hpScale, speedScale, dmgScale, spawnsPerSec };
  }
  if (elapsedSec < 225) {
    return { id: "greu", label: "GREU", color: "#ff8c42", hpScale, speedScale, dmgScale, spawnsPerSec };
  }
  if (minutes >= DISASTER_AT_MIN) {
    return { id: "dezastru", label: "DEZASTRU", color: "#ff1f3d", hpScale, speedScale, dmgScale, spawnsPerSec };
  }
  return { id: "haos", label: "HAOS", color: "#ff4d6d", hpScale, speedScale, dmgScale, spawnsPerSec };
}

/**
 * How a team of 1–4 changes the game. Each player should face about as many enemies as in Solo, so the horde grows in
 * numbers (up to MAX_LIVE_ENEMIES), and in health because teammates cover, heal and revive each other. Bosses, a single
 * target for everyone, grow only in health.
 */
export function getCoopMultipliers(playerCount: number): { hpMult: number; spawnMult: number; bossHpMult: number } {
  const extra = Math.max(1, Math.min(4, playerCount)) - 1;
  // From 3 players on the horde hits MAX_LIVE_ENEMIES, so health has to make up for the missing numbers
  const crowded = extra * (extra - 1);
  return {
    hpMult: 1 + 0.72 * extra + 0.04 * crowded,
    spawnMult: 1 + 0.75 * extra,
    bossHpMult: 1 + 1.4 * extra + 0.03 * crowded,
  };
}

export function pickEnemyKind(rng: () => number, elapsedSec: number, stage = 1): EnemyKind {
  const r = rng();
  if (stage >= 2) {
    if (r < 0.26) return "reporter";
    if (r < 0.46) return "paparazzi";
    if (r < 0.62) return "anchor";
    if (r < 0.83) return "cameraman";
    if (r < 0.89) return "troll";
    return "handcuff";
  }
  if (elapsedSec < 35) return "reporter";
  if (elapsedSec < 75) {
    if (r < 0.62) return "reporter";
    if (r < 0.92) return "paparazzi";
    return "handcuff";
  }
  if (elapsedSec < 115) {
    if (r < 0.42) return "reporter";
    if (r < 0.68) return "paparazzi";
    if (r < 0.90) return "anchor";
    return "handcuff";
  }
  if (r < 0.32) return "reporter";
  if (r < 0.52) return "paparazzi";
  if (r < 0.67) return "anchor";
  if (r < 0.84) return "cameraman";
  if (r < 0.89) return "troll";
  return "handcuff";
}

export function pickSpawnPosition(
  rng: () => number,
  targetX: number,
  targetZ: number,
  colliders: readonly Collider[],
  minRadius = 26,
  maxRadius = 36,
  suits: (x: number, z: number) => boolean = () => true,
): { x: number; z: number } | null {
  for (let attempt = 0; attempt < 16; attempt++) {
    const angle = randRange(rng, 0, Math.PI * 2);
    const dist = randRange(rng, minRadius, maxRadius);
    const x = targetX + Math.cos(angle) * dist;
    const z = targetZ + Math.sin(angle) * dist;
    const resolved = resolveCircleWorld(x, z, 0.9, colliders, false);
    if (Math.hypot(resolved.x - x, resolved.z - z) < 0.2 && suits(x, z)) {
      return { x, z };
    }
  }
  return null;
}
