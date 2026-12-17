import { resolveCircleWorld } from "./collision";
import { randRange } from "./prng";
import type { Collider, DifficultyTierId, EnemyKind } from "./types";

export const MAX_LIVE_ENEMIES = 120;
export const HANDCUFF_FUSE_DURATION = 0.52;

export function isBossKind(kind: EnemyKind): boolean {
  return kind === "mediaBoss" || kind === "justiceBoss" || kind === "iliescu";
}

export interface StageConfig {
  stage: number;
  name: string;
  bossKind: "mediaBoss" | "justiceBoss" | "iliescu";
  sky: { top: string; mid: string; horizon: string };
  fog: string;
  sun: string;
  hemiSky: string;
  hemiGround: string;
}

export function getStageConfig(stage: number): StageConfig {
  const s = Math.max(1, Math.floor(stage));
  const mod = s % 3;
  if (mod === 1) {
    return {
      stage: s,
      name: "Piața de Aur",
      bossKind: "mediaBoss",
      sky: { top: "#2b1d4a", mid: "#c85b3c", horizon: "#f6b666" },
      fog: "#df8c5b",
      sun: "#ffd599",
      hemiSky: "#ffc68a",
      hemiGround: "#4a355d",
    };
  }
  if (mod === 2) {
    return {
      stage: s,
      name: "Gerul Reformei",
      bossKind: "justiceBoss",
      sky: { top: "#10203a", mid: "#366899", horizon: "#9ad8f5" },
      fog: "#6fa8c9",
      sun: "#e2f4ff",
      hemiSky: "#cdeeff",
      hemiGround: "#263b5c",
    };
  }
  return {
    stage: s,
    name: "Sanctuarul Etern",
    bossKind: "iliescu",
    sky: { top: "#220a18", mid: "#8c1d2c", horizon: "#ff9e3d" },
    fog: "#b84a32",
    sun: "#ffbd59",
    hemiSky: "#ffb87a",
    hemiGround: "#3a1426",
  };
}

export function getStageMultipliers(stage: number): { hpMult: number; spawnMult: number; dmgMult: number } {
  const delta = Math.max(0, Math.floor(stage) - 1);
  return {
    hpMult: 1 + 0.35 * delta,
    spawnMult: 1 + 0.14 * delta,
    dmgMult: 1 + 0.22 * delta,
  };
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
}

export const ENEMY_ARCHETYPES: Record<EnemyKind, EnemyArchetype> = {
  reporter: {
    kind: "reporter",
    name: "Reporter de Teren",
    baseHp: 34,
    speed: 4.7,
    damage: 9,
    radius: 0.72,
    scale: 0.92,
    xpValue: 10,
    goldValue: 3,
    knockbackResist: 0,
    ignoreLow: false,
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
  },
  anchor: {
    kind: "anchor",
    name: "Moderator TV",
    baseHp: 145,
    speed: 3.3,
    damage: 19,
    radius: 1.05,
    scale: 1.28,
    xpValue: 36,
    goldValue: 12,
    knockbackResist: 0.5,
    ignoreLow: false,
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
  },
  mediaBoss: {
    kind: "mediaBoss",
    name: "Carul de Reportaj «Breaking News»",
    baseHp: 1250,
    speed: 4.8,
    damage: 24,
    radius: 1.45,
    scale: 2.3,
    xpValue: 320,
    goldValue: 125,
    knockbackResist: 0.8,
    ignoreLow: true,
  },
  justiceBoss: {
    kind: "justiceBoss",
    name: "Instanța Supremă",
    baseHp: 1700,
    speed: 4.6,
    damage: 28,
    radius: 1.45,
    scale: 2.5,
    xpValue: 380,
    goldValue: 145,
    knockbackResist: 0.8,
    ignoreLow: true,
  },
  iliescu: {
    kind: "iliescu",
    name: "Ion Iliescu — Nemuritorul",
    baseHp: 2500,
    speed: 4.5,
    damage: 32,
    radius: 1.35,
    scale: 2.4,
    xpValue: 650,
    goldValue: 260,
    knockbackResist: 0.85,
    ignoreLow: true,
  },
};

export interface DifficultyTier {
  id: DifficultyTierId;
  label: string;
  color: string;
  hpScale: number;
  spawnsPerSec: number;
}

export function getDifficultyTier(elapsedSec: number): DifficultyTier {
  const minutes = Math.max(0, elapsedSec / 60);
  const hpScale = 1 + 0.22 * minutes + 0.04 * minutes * minutes;
  const spawnsPerSec = 0.85 + minutes * 0.42;

  if (elapsedSec < 75) {
    return { id: "usor", label: "UȘOR", color: "#52d17a", hpScale, spawnsPerSec };
  }
  if (elapsedSec < 150) {
    return { id: "mediu", label: "MEDIU", color: "#ffd166", hpScale, spawnsPerSec };
  }
  if (elapsedSec < 225) {
    return { id: "greu", label: "GREU", color: "#ff8c42", hpScale, spawnsPerSec };
  }
  return { id: "haos", label: "HAOS", color: "#ff4d6d", hpScale, spawnsPerSec };
}

export function getCoopMultipliers(playerCount: number): { hpMult: number; spawnMult: number } {
  const n = Math.max(1, Math.min(4, playerCount));
  return {
    hpMult: 1 + 0.45 * (n - 1),
    spawnMult: 1 + 0.35 * (n - 1),
  };
}

export function pickEnemyKind(rng: () => number, elapsedSec: number, stage = 1): EnemyKind {
  const r = rng();
  if (stage >= 2) {
    if (r < 0.22) return "reporter";
    if (r < 0.44) return "paparazzi";
    if (r < 0.64) return "anchor";
    if (r < 0.88) return "cameraman";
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
  if (r < 0.30) return "reporter";
  if (r < 0.52) return "paparazzi";
  if (r < 0.70) return "anchor";
  if (r < 0.89) return "cameraman";
  return "handcuff";
}

export function pickSpawnPosition(
  rng: () => number,
  targetX: number,
  targetZ: number,
  colliders: readonly Collider[],
  minRadius = 26,
  maxRadius = 36,
): { x: number; z: number } | null {
  for (let attempt = 0; attempt < 16; attempt++) {
    const angle = randRange(rng, 0, Math.PI * 2);
    const dist = randRange(rng, minRadius, maxRadius);
    const x = targetX + Math.cos(angle) * dist;
    const z = targetZ + Math.sin(angle) * dist;
    const resolved = resolveCircleWorld(x, z, 0.9, colliders, false);
    if (Math.hypot(resolved.x - x, resolved.z - z) < 0.2) {
      return { x, z };
    }
  }
  return null;
}
