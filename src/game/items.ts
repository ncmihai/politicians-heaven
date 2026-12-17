import { CHARACTERS } from "./characters";
import { SYNERGY_MAP, eligibleSynergies } from "./synergies";
import type { CharacterId, ItemId, SynergyId, UpgradeChoice } from "./types";

export const MAX_WEAPON_SLOTS = 4;
export const MAX_PASSIVE_SLOTS = 4;
export const MAX_ITEM_LEVEL = 5;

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
    description: "+20% viteză de tragere la arma principală per nivel.",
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
    description: "+11% viteză de mișcare și cooldown mai scurt la Dodge.",
  },
  {
    id: "megafon",
    name: "Amplificator de Miting",
    category: "passive",
    tag: "PASIVĂ",
    icon: "📢",
    accent: "#f72585",
    description: "+20% rază și damage la Specială (RMB), cooldown redus per nivel.",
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
    description: "Aruncă plicuri grele în direcția cursorului care străpung toată linia de inamici.",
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
    description: "Trage automat cu monede aurii ghidate spre cel mai apropiat inamic.",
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
    description: "Scandal mediatic din cer: fulger instant pe cei mai apropiați inamici + stun.",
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
    description: "Un nor toxic verde-violet permanent în jurul tău: arde continuu și împinge inamicii.",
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

export function countOwned(items: Record<ItemId, number>, category: "passive" | "weapon"): number {
  let count = 0;
  for (let i = 0; i < ITEMS.length; i++) {
    const item = ITEMS[i]!;
    if (item.category === category && (items[item.id] ?? 0) > 0) count += 1;
  }
  return count;
}

export function isItemEligible(items: Record<ItemId, number>, itemId: ItemId): boolean {
  const lv = items[itemId] ?? 0;
  if (lv >= MAX_ITEM_LEVEL) return false;
  if (lv > 0) return true;
  const cat = ITEM_MAP[itemId].category;
  const cap = cat === "weapon" ? MAX_WEAPON_SLOTS : MAX_PASSIVE_SLOTS;
  return countOwned(items, cat) < cap;
}

export interface ComputedPlayerStats {
  primaryRate: number;
  fireRate: number;
  primaryDamage: number;
  projectileSpeedMult: number;
  projectileCount: number;
  multishotTotalArcRad: number;
  pierce: number;
  explosiveRadius: number;
  explosiveDamageRatio: number;
  explosiveKnockback: number;
  moveSpeed: number;
  dashCooldown: number;
  dodgeInvulnBonus: number;
  specialCooldown: number;
  specialRadius: number;
  specialDamage: number;
  specialRadiusMult: number;
  specialDmgMult: number;
  specialStunMult: number;
  specialHealMult: number;
  megaphoneCooldown: number;
  megaphoneRadius: number;
  megaphoneDamage: number;
  maxHp: number;
  hpRegen: number;
  magnetRadius: number;
  lvlMult: number;
  bancomatInterval: number;
  bancomatCount: number;
  bancomatDamage: number;
  tornadoCount: number;
  tornadoDamage: number;
  tornadoRadius: number;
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
  valizaSpinSpeed: number;
  microfonInterval: number;
  microfonTargets: number;
  microfonDamage: number;
  microfonStun: number;
  sarmaInterval: number;
  sarmaCount: number;
  sarmaDamage: number;
  sarmaRadius: number;
  coruptiaRadius: number;
  coruptiaDamage: number;
  coruptiaInterval: number;
  coruptiaKnockback: number;
}

const MAX_ARC_RAD = (38 * Math.PI) / 180;
const clampLv = (v: number | undefined): number => Math.max(0, Math.min(MAX_ITEM_LEVEL, Math.floor(v ?? 0)));

const VALIZA_COUNTS = [0, 2, 3, 4, 4, 5] as const;
const TORNADA_COUNTS = [0, 1, 2, 3, 4, 4] as const;
const BANCOMAT_COUNTS = [0, 1, 1, 2, 2, 4] as const;
const FLUTURI_COUNTS = [0, 3, 4, 5, 6, 8] as const;
const PLIC_COUNTS = [0, 1, 1, 2, 2, 3] as const;
const SARMA_COUNTS = [0, 1, 1, 2, 2, 3] as const;
const CORUPTIA_RADII = [0, 3.6, 4.15, 4.95, 5.5, 6.8] as const;
const CORUPTIA_INTERVALS = [0, 0.42, 0.39, 0.34, 0.3, 0.24] as const;
const SARMA_RADII = [0, 3.2, 3.6, 4.0, 4.4, 5.2] as const;

export function computePlayerStats(
  items: Record<ItemId, number>,
  teamLevel: number,
  characterId: CharacterId = "sosoaca",
): ComputedPlayerStats {
  const char = CHARACTERS[characterId];
  const lvlMult = 1 + Math.max(0, teamLevel - 1) * 0.06;

  const nCad = clampLv(items.cadenta);
  const nMulti = clampLv(items.multishot);
  const nPierce = clampLv(items.pierce);
  const nExp = clampLv(items.explosive);
  const nVit = clampLv(items.vitalitate);
  const nViteza = clampLv(items.viteza);
  const nMega = clampLv(items.megafon);
  const nBanc = clampLv(items.bancomat);
  const nTorn = clampLv(items.tornada);
  const nFlut = clampLv(items.fluturi);
  const nPlic = clampLv(items.plic);
  const nOug = clampLv(items.ordonanta);
  const nValiza = clampLv(items.valiza);
  const nMic = clampLv(items.microfon);
  const nSarma = clampLv(items.sarma);
  const nCorupt = clampLv(items.coruptia);

  const projectileCount = 1 + nMulti + (nMulti >= 5 ? 1 : 0);
  const stepArc = ((nMulti >= 3 ? 5 : 6) * Math.PI) / 180;
  const multishotTotalArcRad = projectileCount > 1 ? Math.min(MAX_ARC_RAD, (projectileCount - 1) * stepArc) : 0;

  const primaryRate = char.primary.rate * (1 + 0.2 * nCad + (nCad >= 5 ? 0.35 : 0));
  const pierceDmgMult = 1 + 0.15 * nPierce + (nPierce >= 5 ? 0.25 : 0);
  const cadDmgMult = nCad >= 5 ? 1.1 : 1.0;
  const primaryDamage = char.primary.damage * char.primaryDamageMult * pierceDmgMult * cadDmgMult * lvlMult;
  const projectileSpeedMult = 1 + (nCad >= 3 ? 0.08 : 0) + (nPierce >= 3 ? 0.12 : 0);

  const speedMult = Math.min(1.85, 1 + 0.11 * nViteza + (nViteza >= 5 ? 0.12 : 0));
  const dashCooldown = nViteza >= 5 ? 0.85 : 1.65 * (1 - 0.08 * nViteza);

  const specialRadiusMult = 1 + 0.2 * nMega;
  const specialDmgMult = (1 + 0.2 * nMega + (nMega >= 5 ? 0.3 : 0)) * lvlMult;
  const specialCdMult = nMega >= 5 ? 0.42 : 1 - 0.1 * nMega;
  const specialCooldown = char.special.cooldown * specialCdMult;
  const specialRadius = char.special.radius * specialRadiusMult;
  const specialDamage = char.special.damage * specialDmgMult;
  const specialStunMult = nMega >= 3 ? 1.25 : 1.0;
  const specialHealMult = nMega >= 3 ? 1.25 : 1.0;

  return {
    primaryRate,
    fireRate: primaryRate,
    primaryDamage,
    projectileSpeedMult,
    projectileCount,
    multishotTotalArcRad,
    pierce: char.primary.basePierce + nPierce + (nPierce >= 5 ? 1 : 0),
    explosiveRadius: nExp > 0 ? 2.4 + 0.45 * (nExp - 1) + (nExp >= 3 ? 0.4 : 0) : 0,
    explosiveDamageRatio: nExp > 0 ? 0.35 + 0.15 * (nExp - 1) + (nExp >= 5 ? 0.3 : 0) : 0,
    explosiveKnockback: nExp >= 5 ? 4.0 : 0,
    moveSpeed: char.moveSpeed * speedMult,
    dashCooldown,
    dodgeInvulnBonus: nViteza >= 3 ? 0.06 : 0,
    specialCooldown,
    specialRadius,
    specialDamage,
    specialRadiusMult,
    specialDmgMult,
    specialStunMult,
    specialHealMult,
    megaphoneCooldown: specialCooldown,
    megaphoneRadius: specialRadius,
    megaphoneDamage: specialDamage,
    maxHp: char.maxHp + 25 * nVit + (nVit >= 5 ? 40 : 0),
    hpRegen: 0.6 + 1.0 * nVit + (nVit >= 3 ? 1.0 : 0),
    magnetRadius: 4.5 * char.magnetMult * (1 + 0.22 * nVit),
    lvlMult,
    bancomatInterval: nBanc > 0 ? Math.max(0.55, 1.8 - 0.22 * (nBanc - 1)) : 0,
    bancomatCount: BANCOMAT_COUNTS[nBanc]!,
    bancomatDamage: nBanc > 0 ? (22 + 8 * (nBanc - 1)) * lvlMult : 0,
    tornadoCount: TORNADA_COUNTS[nTorn]!,
    tornadoDamage: nTorn > 0 ? (14 + 6 * (nTorn - 1)) * lvlMult : 0,
    tornadoRadius: nTorn >= 5 ? 2.5 : 2.3,
    fluturiInterval: nFlut > 0 ? Math.max(1.4, 3.2 - 0.3 * (nFlut - 1)) : 0,
    fluturiCount: FLUTURI_COUNTS[nFlut]!,
    fluturiDamage: nFlut > 0 ? (26 + 8 * (nFlut - 1)) * lvlMult : 0,
    plicInterval: nPlic > 0 ? Math.max(0.65, 1.55 - 0.16 * (nPlic - 1)) : 0,
    plicCount: PLIC_COUNTS[nPlic]!,
    plicDamage: nPlic > 0 ? (36 + 12 * (nPlic - 1)) * lvlMult : 0,
    ordonantaInterval: nOug > 0 ? Math.max(0.95, 2.2 - 0.22 * (nOug - 1)) : 0,
    ordonantaCount: nOug > 0 ? Math.min(7, 3 + (nOug - 1)) : 0,
    ordonantaDamage: nOug > 0 ? (22 + 7 * (nOug - 1)) * lvlMult : 0,
    valizaCount: VALIZA_COUNTS[nValiza]!,
    valizaDamage: nValiza > 0 ? (28 + 10 * (nValiza - 1)) * lvlMult : 0,
    valizaSpinSpeed: nValiza >= 5 ? 5.4 : nValiza >= 3 ? 4.4 : 3.6,
    microfonInterval: nMic > 0 ? Math.max(0.85, 2.0 - 0.2 * (nMic - 1)) : 0,
    microfonTargets: nMic > 0 ? Math.min(6, 1 + nMic) : 0,
    microfonDamage: nMic > 0 ? (42 + 14 * (nMic - 1)) * lvlMult : 0,
    microfonStun: nMic >= 5 ? 0.75 : nMic >= 3 ? 0.5 : 0.35,
    sarmaInterval: nSarma > 0 ? Math.max(1.1, 2.5 - 0.22 * (nSarma - 1)) : 0,
    sarmaCount: SARMA_COUNTS[nSarma]!,
    sarmaDamage: nSarma > 0 ? (55 + 18 * (nSarma - 1)) * lvlMult : 0,
    sarmaRadius: SARMA_RADII[nSarma]!,
    coruptiaRadius: CORUPTIA_RADII[nCorupt]!,
    coruptiaDamage: nCorupt > 0 ? (16 + 7 * (nCorupt - 1)) * lvlMult : 0,
    coruptiaInterval: CORUPTIA_INTERVALS[nCorupt]!,
    coruptiaKnockback: nCorupt >= 5 ? 7.2 : nCorupt >= 3 ? 6.4 : 5.8,
  };
}

export function describeLevel(itemId: ItemId, nextLevel: number): { summary: string; milestone?: string } {
  const lv = clampLv(nextLevel);
  switch (itemId) {
    case "cadenta":
      return {
        summary: lv === 5 ? "+55% cadență la focul principal și +10% damage." : "+20% viteză de tragere la arma principală.",
        milestone: lv === 3 ? "PRAG Lv 3: +8% viteză proiectile" : lv === 5 ? "MAX Lv 5: +35% bonus cadență & +10% dmg" : undefined,
      };
    case "multishot":
      return {
        summary: lv === 5 ? "+2 proiectile bonus (7 în total, evantai ≤ 38°)." : "+1 proiectil în evantai la fiecare foc.",
        milestone: lv === 3 ? "PRAG Lv 3: evantai mai concentrat (5°)" : lv === 5 ? "MAX Lv 5: +1 proiectil suplimentar" : undefined,
      };
    case "pierce":
      return {
        summary: lv === 5 ? "+2 penetrare (total +6) și +40% damage principal." : "+1 penetrare și +15% damage la focul principal.",
        milestone: lv === 3 ? "PRAG Lv 3: +12% viteză proiectile" : lv === 5 ? "MAX Lv 5: +1 penetrare bonus & +25% dmg" : undefined,
      };
    case "explosive":
      return {
        summary: lv === 1 ? "Focul principal explodează (rază 2.4 u, 35% dmg)." : "Explozie mai mare (+0.45 u rază, +15% dmg).",
        milestone: lv === 3 ? "PRAG Lv 3: +0.4 u rază bonus" : lv === 5 ? "MAX Lv 5: +30% dmg & knockback 4.0" : undefined,
      };
    case "viteza":
      return {
        summary: lv === 5 ? "+23% viteză (plafon 1.85×), Dodge CD 0.85 s." : "+11% viteză de mișcare, −8% cooldown Dodge.",
        milestone: lv === 3 ? "PRAG Lv 3: +0.06 s i-frames la Dodge" : lv === 5 ? "MAX Lv 5: Dodge CD 0.85 s & +12% viteză" : undefined,
      };
    case "megafon":
      return {
        summary: lv === 5 ? "+20% rază, +50% dmg Specială, CD 0.42× bază." : "+20% rază și dmg Specială, −10% cooldown.",
        milestone: lv === 3 ? "PRAG Lv 3: +25% stun & heal la Specială" : lv === 5 ? "MAX Lv 5: CD 0.42× & +30% dmg Specială" : undefined,
      };
    case "vitalitate":
      return {
        summary: lv === 5 ? "+65 HP maxim, +1 HP/s regen, +22% magnet, heal complet." : "+25 HP maxim, +25 heal, +1 HP/s regen, +22% magnet.",
        milestone: lv === 3 ? "PRAG Lv 3: +1.0 HP/s regenerare extra" : lv === 5 ? "MAX Lv 5: +40 HP extra & heal complet" : undefined,
      };
    case "plic":
      return {
        summary: `${PLIC_COUNTS[lv]} plic${PLIC_COUNTS[lv]! > 1 ? "uri" : ""} penetrante spre cursor, +12 dmg, mai rapid.`,
        milestone: lv === 3 ? "PRAG Lv 3: 2 plicuri simultan" : lv === 5 ? "MAX Lv 5: 3 plicuri rapide în salvă" : undefined,
      };
    case "ordonanta":
      return {
        summary: `Evantai de ${Math.min(7, 3 + Math.max(0, lv - 1))} OUG-uri cu knockback, +7 dmg, mai rapid.`,
        milestone: lv === 3 ? "PRAG Lv 3: 5 OUG-uri & CD redus" : lv === 5 ? "MAX Lv 5: 7 OUG-uri în evantai complet" : undefined,
      };
    case "valiza":
      return {
        summary: `${VALIZA_COUNTS[lv]} valize diplomatice orbitale (+10 dmg/valiză).`,
        milestone: lv === 3 ? "PRAG Lv 3: 4 valize & rotație rapidă" : lv === 5 ? "MAX Lv 5: 5 valize turbo-rotative" : undefined,
      };
    case "tornada":
      return {
        summary: `${TORNADA_COUNTS[lv]} tornad${TORNADA_COUNTS[lv]! > 1 ? "e" : "ă"} de nisip orbitale (+6 dmg/tick).`,
        milestone: lv === 3 ? "PRAG Lv 3: 3 tornade simultane" : lv === 5 ? "MAX Lv 5: rază măturare mărită la 2.5 u" : undefined,
      };
    case "bancomat":
      return {
        summary: `Trage ${BANCOMAT_COUNTS[lv]} moned${BANCOMAT_COUNTS[lv]! > 1 ? "e" : "ă"} ghidate (+8 dmg, mai rapid).`,
        milestone: lv === 3 ? "PRAG Lv 3: 2 monede pe salvă" : lv === 5 ? "MAX Lv 5: 4 monede rapide ghidate" : undefined,
      };
    case "fluturi":
      return {
        summary: `Eliberează ${FLUTURI_COUNTS[lv]} fluturi luminoși ghidați (+8 dmg).`,
        milestone: lv === 3 ? "PRAG Lv 3: 5 fluturi & CD redus" : lv === 5 ? "MAX Lv 5: 8 fluturi în roi" : undefined,
      };
    case "microfon":
      return {
        summary: `Fulgeră ${Math.min(6, 1 + lv)} inamici apropiați (+14 dmg, stun).`,
        milestone: lv === 3 ? "PRAG Lv 3: stun mărit la 0.50 s" : lv === 5 ? "MAX Lv 5: 6 ținte & stun 0.75 s" : undefined,
      };
    case "sarma":
      return {
        summary: `Aruncă ${SARMA_COUNTS[lv]} oal${SARMA_COUNTS[lv]! > 1 ? "e" : "ă"} cu sarmale (rază ${SARMA_RADII[lv]} u, +18 dmg).`,
        milestone: lv === 3 ? "PRAG Lv 3: 2 oale pe salvă" : lv === 5 ? "MAX Lv 5: 3 oale & rază masivă 5.2 u" : undefined,
      };
    case "coruptia":
      return {
        summary: `Aură toxică rază ${CORUPTIA_RADII[lv]} u, tick la ${CORUPTIA_INTERVALS[lv]} s (+7 dmg).`,
        milestone: lv === 3 ? "PRAG Lv 3: rază 4.95 u & knockback 6.4" : lv === 5 ? "MAX Lv 5: rază 6.8 u, 0.24 s tick, kb 7.2" : undefined,
      };
  }
}

export interface ChoicePoolPlayer {
  items: Record<ItemId, number>;
  synergies: readonly SynergyId[];
}

export function isChoiceEligible(player: ChoicePoolPlayer, choice: UpgradeChoice): boolean {
  if (choice.kind === "reserve") return true;
  if (choice.kind === "item") return isItemEligible(player.items, choice.itemId);
  if (player.synergies.includes(choice.synergyId)) return false;
  const [a, b] = SYNERGY_MAP[choice.synergyId].requires;
  return (player.items[a] ?? 0) >= 2 && (player.items[b] ?? 0) >= 2;
}

function buildWeightedCandidates(player: ChoicePoolPlayer): { choice: UpgradeChoice; weight: number }[] {
  const out: { choice: UpgradeChoice; weight: number }[] = [];
  for (let i = 0; i < ITEMS.length; i++) {
    const item = ITEMS[i]!;
    if (!isItemEligible(player.items, item.id)) continue;
    const owned = (player.items[item.id] ?? 0) > 0;
    out.push({ choice: { kind: "item", itemId: item.id }, weight: owned ? 2.4 : 1.0 });
  }
  const syns = eligibleSynergies(player.items, player.synergies);
  for (let i = 0; i < syns.length; i++) {
    out.push({ choice: { kind: "synergy", synergyId: syns[i]! }, weight: 3.8 });
  }
  return out;
}

function pickWeightedIndex(entries: { weight: number }[], rng: () => number): number {
  let total = 0;
  for (let i = 0; i < entries.length; i++) total += entries[i]!.weight;
  if (total <= 0) return 0;
  let roll = rng() * total;
  for (let i = 0; i < entries.length; i++) {
    roll -= entries[i]!.weight;
    if (roll <= 0) return i;
  }
  return entries.length - 1;
}

/** Draws 1–3 distinct weighted eligible upgrades (at most 1 Duo Synergy per roll; pads with 1 reserve if < 3). */
export function rollUpgradeChoices(rng: () => number, player: ChoicePoolPlayer): UpgradeChoice[] {
  let pool = buildWeightedCandidates(player);
  const picked: UpgradeChoice[] = [];
  while (picked.length < 3 && pool.length > 0) {
    const idx = pickWeightedIndex(pool, rng);
    const entry = pool.splice(idx, 1)[0]!;
    picked.push(entry.choice);
    if (entry.choice.kind === "synergy") {
      pool = pool.filter((e) => e.choice.kind !== "synergy");
    }
  }

  if (picked.length < 3) {
    picked.push({ kind: "reserve" });
  }
  return picked;
}

/** Draws 1 weighted eligible upgrade for chests and Elite Mini-Boss drops (falls back to reserve). */
export function rollSingleChoice(rng: () => number, player: ChoicePoolPlayer): UpgradeChoice {
  const pool = buildWeightedCandidates(player);
  if (pool.length === 0) return { kind: "reserve" };
  return pool[pickWeightedIndex(pool, rng)]!.choice;
}
