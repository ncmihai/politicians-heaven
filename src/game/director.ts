import { resolveCircleWorld } from "./collision";
import { randRange } from "./prng";
import type { Collider, DifficultyTierId, EnemyKind } from "./types";

export const MAX_LIVE_ENEMIES = 120;

export function isBossKind(kind: EnemyKind): boolean {
  return kind === "boss" || kind === "iceBoss" || kind === "iliescu";
}

export interface StageConfig {
  stage: number;
  name: string;
  bossKind: "boss" | "iceBoss" | "iliescu";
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
      bossKind: "boss",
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
      bossKind: "iceBoss",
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
  forest: {
    kind: "forest",
    name: "Dragon Verde",
    baseHp: 32,
    speed: 4.6,
    damage: 9,
    radius: 0.72,
    scale: 0.85,
    xpValue: 10,
    goldValue: 3,
    knockbackResist: 0,
    ignoreLow: false,
  },
  sand: {
    kind: "sand",
    name: "Dragon de Nisip",
    baseHp: 24,
    speed: 7.5,
    damage: 11,
    radius: 0.62,
    scale: 0.72,
    xpValue: 14,
    goldValue: 4,
    knockbackResist: 0,
    ignoreLow: false,
  },
  ice: {
    kind: "ice",
    name: "Dragon de Gheață",
    baseHp: 135,
    speed: 3.3,
    damage: 18,
    radius: 1.05,
    scale: 1.35,
    xpValue: 35,
    goldValue: 12,
    knockbackResist: 0.5,
    ignoreLow: false,
  },
  fire: {
    kind: "fire",
    name: "Dragon de Foc",
    baseHp: 68,
    speed: 4.1,
    damage: 15,
    radius: 0.85,
    scale: 1.0,
    xpValue: 25,
    goldValue: 9,
    knockbackResist: 0.15,
    ignoreLow: false,
  },
  elite: {
    kind: "elite",
    name: "Dragon Elită de Gheață",
    baseHp: 460,
    speed: 4.0,
    damage: 22,
    radius: 1.25,
    scale: 1.75,
    xpValue: 110,
    goldValue: 45,
    knockbackResist: 0.65,
    ignoreLow: false,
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
  boss: {
    kind: "boss",
    name: "Mega-Dragonul de Foc",
    baseHp: 1200,
    speed: 4.8,
    damage: 24,
    radius: 1.35,
    scale: 2.4,
    xpValue: 300,
    goldValue: 120,
    knockbackResist: 0.8,
    ignoreLow: true,
  },
  iceBoss: {
    kind: "iceBoss",
    name: "Mega-Dragonul de Gheață",
    baseHp: 1650,
    speed: 4.6,
    damage: 28,
    radius: 1.4,
    scale: 2.5,
    xpValue: 350,
    goldValue: 140,
    knockbackResist: 0.8,
    ignoreLow: true,
  },
  iliescu: {
    kind: "iliescu",
    name: "Ion Iliescu — Nemuritorul",
    baseHp: 2200,
    speed: 4.4,
    damage: 32,
    radius: 1.35,
    scale: 2.4,
    xpValue: 600,
    goldValue: 250,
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
  if (stage >= 2) {
    const r = rng();
    if (r < 0.26) return "forest";
    if (r < 0.54) return "sand";
    if (r < 0.78) return "ice";
    return "fire";
  }
  if (elapsedSec < 40) return "forest";
  if (elapsedSec < 75) return rng() < 0.7 ? "forest" : "sand";
  if (elapsedSec < 110) {
    const r = rng();
    if (r < 0.52) return "forest";
    if (r < 0.82) return "sand";
    return "ice";
  }
  const r = rng();
  if (r < 0.38) return "forest";
  if (r < 0.65) return "sand";
  if (r < 0.84) return "ice";
  return "fire";
}

export function pickSpawnPosition(
  rng: () => number,
  targetX: number,
  targetZ: number,
  colliders: readonly Collider[],
): { x: number; z: number } | null {
  for (let attempt = 0; attempt < 16; attempt++) {
    const angle = randRange(rng, 0, Math.PI * 2);
    const dist = randRange(rng, 26, 36);
    const x = targetX + Math.cos(angle) * dist;
    const z = targetZ + Math.sin(angle) * dist;
    const res = resolveCircleWorld(x, z, 1.25, colliders, false);
    if (!res.hit) return { x, z };
  }
  const angle = randRange(rng, 0, Math.PI * 2);
  const res = resolveCircleWorld(targetX + Math.cos(angle) * 30, targetZ + Math.sin(angle) * 30, 1.25, colliders, false);
  return { x: res.x, z: res.z };
}
