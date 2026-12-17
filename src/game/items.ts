import type { ItemId } from "./types";

export interface ItemDef {
  id: ItemId;
  name: string;
  category: "passive" | "weapon";
  tag: string;
  icon: string;
  accent: string;
  description: string;
}

export const ITEMS: readonly ItemDef[] = [
  {
    id: "cadenta",
    name: "Cafea de Parlament",
    category: "passive",
    tag: "PASIVĂ",
    icon: "⚡",
    accent: "#ffd166",
    description: "+22% viteză de tragere la arma principală.",
  },
  {
    id: "multishot",
    name: "Amendament Multiplu",
    category: "passive",
    tag: "PASIVĂ",
    icon: "🔱",
    accent: "#ff9f43",
    description: "+1 proiectil suplimentar în evantai la fiecare foc.",
  },
  {
    id: "pierce",
    name: "Dosar cu Șină",
    category: "passive",
    tag: "PASIVĂ",
    icon: "📎",
    accent: "#6ec6ff",
    description: "+1 penetrare prin inamici și +15% damage la focul principal.",
  },
  {
    id: "explosive",
    name: "Moțiune Explozivă",
    category: "passive",
    tag: "PASIVĂ",
    icon: "💥",
    accent: "#ff595e",
    description: "Focul principal explodează la impact și lovește zona din jur.",
  },
  {
    id: "viteza",
    name: "Girofar Turbo",
    category: "passive",
    tag: "PASIVĂ",
    icon: "🚨",
    accent: "#4cc9f0",
    description: "+12% viteză de mișcare și cooldown mai scurt la Dash.",
  },
  {
    id: "megafon",
    name: "Amplificator de Miting",
    category: "passive",
    tag: "PASIVĂ",
    icon: "📢",
    accent: "#f72585",
    description: "+22% rază și damage la Megafon, cooldown redus cu 12%.",
  },
  {
    id: "vitalitate",
    name: "Imunitate Parlamentară",
    category: "passive",
    tag: "PASIVĂ",
    icon: "🛡️",
    accent: "#52d17a",
    description: "+25 HP maxim, vindecare instantă, regenerare și magnet XP.",
  },
  {
    id: "plic",
    name: "Plicul cu Șpagă",
    category: "weapon",
    tag: "DIRECȚIONALĂ",
    icon: "✉️",
    accent: "#9ef08a",
    description: "Aruncă plicuri grele în direcția cursorului care străpung toată linia de dragoni.",
  },
  {
    id: "ordonanta",
    name: "Ordonanța de Urgență",
    category: "weapon",
    tag: "DIRECȚIONALĂ",
    icon: "📜",
    accent: "#ffe0a3",
    description: "Evantai de OUG-uri aruncate spre cursor care împing înapoi hoarda (knockback).",
  },
  {
    id: "valiza",
    name: "Valiza cu Bani",
    category: "weapon",
    tag: "ORBITALĂ",
    icon: "💼",
    accent: "#ffbe55",
    description: "Valize diplomatice care se învârt rapid în jurul tău ca un scut rotativ (până la 5).",
  },
  {
    id: "tornada",
    name: "Tornada de Nisip",
    category: "weapon",
    tag: "ORBITALĂ",
    icon: "🌪️",
    accent: "#e8b860",
    description: "Vârtej de nisip care orbitează la distanță medie și împinge hoarda.",
  },
  {
    id: "bancomat",
    name: "Bancomatul lui ECinstit",
    category: "weapon",
    tag: "AUTO-AIM",
    icon: "🏧",
    accent: "#ffd700",
    description: "Trage automat cu monede aurii ghidate spre cel mai apropiat dragon.",
  },
  {
    id: "fluturi",
    name: "Fluturii Haosului",
    category: "weapon",
    tag: "AUTO-AIM",
    icon: "🦋",
    accent: "#c77dff",
    description: "Lansează periodic fluturi luminoși care vânează inamicii din jur.",
  },
  {
    id: "microfon",
    name: "Microfonul de Presă",
    category: "weapon",
    tag: "AUTO-AIM",
    icon: "🎙️",
    accent: "#ff66c4",
    description: "Scandal mediatic din cer: fulger instant pe cei mai apropiați dragoni + stun.",
  },
  {
    id: "sarma",
    name: "Sarma de Protocol",
    category: "weapon",
    tag: "AUTO-AIM",
    icon: "🥟",
    accent: "#ff8c42",
    description: "Aruncă o oală cu sarmale pe arc spre inamici — explodează masiv AoE la impact.",
  },
  {
    id: "coruptia",
    name: "Corupția",
    category: "weapon",
    tag: "AURĂ · AoE",
    icon: "☁️",
    accent: "#a8ff60",
    description: "Un nor toxic verde-violet permanent în jurul tău: arde continuu și împinge dragonii.",
  },
] as const;

export const ITEM_MAP: Record<ItemId, ItemDef> = Object.fromEntries(ITEMS.map((item) => [item.id, item])) as Record<
  ItemId,
  ItemDef
>;

export function emptyItemBag(): Record<ItemId, number> {
  return {
    cadenta: 0,
    multishot: 0,
    pierce: 0,
    explosive: 0,
    viteza: 0,
    megafon: 0,
    vitalitate: 0,
    bancomat: 0,
    tornada: 0,
    fluturi: 0,
    plic: 0,
    ordonanta: 0,
    valiza: 0,
    microfon: 0,
    sarma: 0,
    coruptia: 0,
  };
}

export interface ComputedPlayerStats {
  fireRate: number;
  primaryDamage: number;
  projectileCount: number;
  multishotTotalArcRad: number;
  pierce: number;
  explosiveRadius: number;
  explosiveDamageRatio: number;
  moveSpeed: number;
  dashCooldown: number;
  megaphoneCooldown: number;
  megaphoneRadius: number;
  megaphoneDamage: number;
  maxHp: number;
  hpRegen: number;
  magnetRadius: number;
  bancomatInterval: number;
  bancomatCount: number;
  bancomatDamage: number;
  tornadoCount: number;
  tornadoDamage: number;
  fluturiInterval: number;
  fluturiCount: number;
  fluturiDamage: number;
  plicInterval: number;
  plicCount: number;
  plicDamage: number;
  ordonantaInterval: number;
  ordonantaCount: number;
  ordonantaDamage: number;
  valizaCount: number;
  valizaDamage: number;
  microfonInterval: number;
  microfonTargets: number;
  microfonDamage: number;
  sarmaInterval: number;
  sarmaCount: number;
  sarmaDamage: number;
  sarmaRadius: number;
  coruptiaRadius: number;
  coruptiaDamage: number;
  coruptiaInterval: number;
}

const MAX_ARC_RAD = (36 * Math.PI) / 180;
const STEP_ARC_RAD = (6 * Math.PI) / 180;

export function computePlayerStats(items: Record<ItemId, number>, teamLevel: number): ComputedPlayerStats {
  const lvlMult = 1 + Math.max(0, teamLevel - 1) * 0.06;

  const nCadenta = items.cadenta ?? 0;
  const nMulti = items.multishot ?? 0;
  const nPierce = items.pierce ?? 0;
  const nExp = items.explosive ?? 0;
  const nViteza = items.viteza ?? 0;
  const nMega = items.megafon ?? 0;
  const nVit = items.vitalitate ?? 0;
  const nBanc = items.bancomat ?? 0;
  const nTorn = items.tornada ?? 0;
  const nFlut = items.fluturi ?? 0;
  const nPlic = items.plic ?? 0;
  const nOug = items.ordonanta ?? 0;
  const nValiza = items.valiza ?? 0;
  const nMic = items.microfon ?? 0;
  const nSarma = items.sarma ?? 0;
  const nCorupt = items.coruptia ?? 0;

  const projectileCount = 1 + nMulti;
  const multishotTotalArcRad = projectileCount > 1 ? Math.min(MAX_ARC_RAD, (projectileCount - 1) * STEP_ARC_RAD) : 0;

  return {
    fireRate: 3.6 * (1 + 0.22 * nCadenta),
    primaryDamage: 18 * (1 + 0.15 * nPierce) * lvlMult,
    projectileCount,
    multishotTotalArcRad,
    pierce: nPierce,
    explosiveRadius: nExp > 0 ? 2.4 + 0.45 * (nExp - 1) : 0,
    explosiveDamageRatio: nExp > 0 ? 0.35 + 0.15 * (nExp - 1) : 0,
    moveSpeed: 9.5 * Math.min(1.85, 1 + 0.12 * nViteza),
    dashCooldown: Math.max(0.85, 1.65 * Math.pow(0.9, nViteza)),
    megaphoneCooldown: Math.max(2.2, 6.5 * Math.pow(0.88, nMega)),
    megaphoneRadius: 7.5 * (1 + 0.22 * nMega),
    megaphoneDamage: 45 * (1 + 0.22 * nMega) * lvlMult,
    maxHp: 100 + 25 * nVit,
    hpRegen: 0.6 + 1.0 * nVit,
    magnetRadius: 4.5 * (1 + 0.25 * nVit),
    bancomatInterval: nBanc > 0 ? Math.max(0.55, 1.8 - 0.22 * (nBanc - 1)) : 0,
    bancomatCount: nBanc > 0 ? 1 + Math.floor((nBanc - 1) / 2) : 0,
    bancomatDamage: nBanc > 0 ? (22 + 8 * (nBanc - 1)) * lvlMult : 0,
    tornadoCount: Math.min(4, nTorn),
    tornadoDamage: nTorn > 0 ? (14 + 6 * (nTorn - 1)) * lvlMult : 0,
    fluturiInterval: nFlut > 0 ? Math.max(1.4, 3.2 - 0.3 * (nFlut - 1)) : 0,
    fluturiCount: nFlut > 0 ? 2 + nFlut : 0,
    fluturiDamage: nFlut > 0 ? (26 + 8 * (nFlut - 1)) * lvlMult : 0,
    plicInterval: nPlic > 0 ? Math.max(0.65, 1.55 - 0.16 * (nPlic - 1)) : 0,
    plicCount: nPlic > 0 ? 1 + Math.floor((nPlic - 1) / 2) : 0,
    plicDamage: nPlic > 0 ? (36 + 12 * (nPlic - 1)) * lvlMult : 0,
    ordonantaInterval: nOug > 0 ? Math.max(0.95, 2.2 - 0.22 * (nOug - 1)) : 0,
    ordonantaCount: nOug > 0 ? Math.min(7, 3 + (nOug - 1)) : 0,
    ordonantaDamage: nOug > 0 ? (22 + 7 * (nOug - 1)) * lvlMult : 0,
    valizaCount: nValiza > 0 ? Math.min(5, 1 + nValiza) : 0,
    valizaDamage: nValiza > 0 ? (28 + 10 * (nValiza - 1)) * lvlMult : 0,
    microfonInterval: nMic > 0 ? Math.max(0.85, 2.0 - 0.2 * (nMic - 1)) : 0,
    microfonTargets: nMic > 0 ? Math.min(6, 1 + nMic) : 0,
    microfonDamage: nMic > 0 ? (42 + 14 * (nMic - 1)) * lvlMult : 0,
    sarmaInterval: nSarma > 0 ? Math.max(1.1, 2.5 - 0.22 * (nSarma - 1)) : 0,
    sarmaCount: nSarma > 0 ? Math.min(3, 1 + Math.floor((nSarma - 1) / 2)) : 0,
    sarmaDamage: nSarma > 0 ? (55 + 18 * (nSarma - 1)) * lvlMult : 0,
    sarmaRadius: nSarma > 0 ? Math.min(5.2, 3.2 + 0.35 * (nSarma - 1)) : 0,
    coruptiaRadius: nCorupt > 0 ? Math.min(6.8, 3.6 + 0.55 * (nCorupt - 1)) : 0,
    coruptiaDamage: nCorupt > 0 ? (16 + 7 * (nCorupt - 1)) * lvlMult : 0,
    coruptiaInterval: nCorupt > 0 ? Math.max(0.24, 0.42 - 0.025 * (nCorupt - 1)) : 0,
  };
}

/** Draws 3 distinct items deterministically using partial Fisher-Yates shuffle. */
export function rollUpgradeChoices(rng: () => number): [ItemId, ItemId, ItemId] {
  const pool = ITEMS.map((i) => i.id);
  for (let i = 0; i < 3; i++) {
    const j = i + Math.floor(rng() * (pool.length - i));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  return [pool[0]!, pool[1]!, pool[2]!];
}
