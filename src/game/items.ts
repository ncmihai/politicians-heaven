import { CHARACTERS } from "./characters";
import { type LawId, lawMods } from "./laws";
import { FUGAR_SPEED_MULT } from "./platforms";
import { promiseMods } from "./promises";
import type { CharacterId, ItemId, PlatformId, PlayerState, PromiseId, RunState, UpgradeChoice } from "./types";

export const MAX_WEAPON_SLOTS = 3;
export const MAX_PASSIVE_SLOTS = 3;
export const MAX_ITEM_LEVEL = 5;
/** Stored level of an evolved weapon: one past the normal maximum. */
export const EVOLVED_LEVEL = 6;
const EVOLVED_DMG_MULT = 1.6;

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
    description: "Toate armele trag mai repede.",
  },
  {
    id: "multishot",
    name: "Amendament Multiplu",
    category: "passive",
    tag: "PASIVĂ",
    icon: "🔱",
    accent: "#ff9f43",
    description: "Mai multe proiectile la fiecare armă, nu doar la focul principal.",
  },
  {
    id: "pierce",
    name: "Dosar cu Șină",
    category: "passive",
    tag: "PASIVĂ",
    icon: "📎",
    accent: "#6ec6ff",
    description: "Proiectilele străpung mai mulți inamici și toate armele lovesc mai tare.",
  },
  {
    id: "explosive",
    name: "Moțiune Explozivă",
    category: "passive",
    tag: "PASIVĂ",
    icon: "💥",
    accent: "#ff595e",
    description: "Loviturile armelor explodează la intervale scurte.",
  },
  {
    id: "viteza",
    name: "Girofar Turbo",
    category: "passive",
    tag: "PASIVĂ",
    icon: "🚨",
    accent: "#4cc9f0",
    description: "Alergi mai repede, faci Dodge mai des, iar armele care se învârt accelerează.",
  },
  {
    id: "megafon",
    name: "Amplificator de Miting",
    category: "passive",
    tag: "PASIVĂ",
    icon: "📢",
    accent: "#f72585",
    description: "Zonele și proiectilele sunt mai mari, iar Speciala lovește mai tare și mai des.",
  },
  {
    id: "vitalitate",
    name: "Imunitate Parlamentară",
    category: "passive",
    tag: "PASIVĂ",
    icon: "🛡️",
    accent: "#52d17a",
    description: "Mai multă viață, regenerare și magnet; la maxim scapi o dată pe etapă de moarte.",
  },
  {
    id: "plic",
    name: "Plicul cu Șpagă",
    category: "weapon",
    tag: "SPRE CURSOR",
    icon: "✉️",
    accent: "#9ef08a",
    description: "Aruncă plicuri grele în direcția cursorului care străpung toată linia de inamici.",
  },
  {
    id: "ordonanta",
    name: "Ordonanța de Urgență",
    category: "weapon",
    tag: "SPRE CURSOR",
    icon: "📜",
    accent: "#ffe0a3",
    description: "Evantai de OUG-uri aruncate spre cursor care împing înapoi hoarda (knockback).",
  },
  {
    id: "valiza",
    name: "Valiza cu Bani",
    category: "weapon",
    tag: "SE ROTEȘTE",
    icon: "💼",
    accent: "#ffbe55",
    description: "Valize diplomatice care se învârt rapid în jurul tău ca un scut rotativ (până la 5).",
  },
  {
    id: "tornada",
    name: "Tornada de Nisip",
    category: "weapon",
    tag: "SE ROTEȘTE",
    icon: "🌪️",
    accent: "#e8b860",
    description: "Vârtej de nisip care orbitează la distanță medie și împinge hoarda.",
  },
  {
    id: "bancomat",
    name: "Bancomatul lui ECinstit",
    category: "weapon",
    tag: "ȚINTEȘTE SINGURĂ",
    icon: "🏧",
    accent: "#ffd700",
    description: "Trage automat cu monede aurii ghidate spre cel mai apropiat inamic.",
  },
  {
    id: "fluturi",
    name: "Fluturii Haosului",
    category: "weapon",
    tag: "ȚINTEȘTE SINGURĂ",
    icon: "🦋",
    accent: "#c77dff",
    description: "Lansează periodic fluturi luminoși care vânează inamicii din jur.",
  },
  {
    id: "microfon",
    name: "Microfonul de Presă",
    category: "weapon",
    tag: "ȚINTEȘTE SINGURĂ",
    icon: "🎙️",
    accent: "#ff66c4",
    description: "Scandal mediatic din cer: fulger instant pe cei mai apropiați inamici + stun.",
  },
  {
    id: "sarma",
    name: "Sarma de Protocol",
    category: "weapon",
    tag: "ȚINTEȘTE SINGURĂ",
    icon: "🥟",
    accent: "#ff8c42",
    description: "Aruncă o oală cu sarmale pe arc spre inamici — explodează masiv AoE la impact.",
  },
  {
    id: "coruptia",
    name: "Corupția",
    category: "weapon",
    tag: "ÎN JURUL TĂU",
    icon: "☁️",
    accent: "#a8ff60",
    description: "Un nor toxic verde-violet permanent în jurul tău: arde continuu și împinge inamicii.",
  },
] as const;

export const ITEM_MAP: Record<ItemId, ItemDef> = Object.fromEntries(ITEMS.map((item) => [item.id, item])) as Record<
  ItemId,
  ItemDef
>;

export interface EvolutionDef {
  name: string;
  icon: string;
  needs: ItemId;
  description: string;
}

export function canEvolve(items: Record<ItemId, number>, itemId: ItemId): boolean {
  const evo = EVOLUTIONS[itemId];
  return evo !== undefined && items[itemId] === MAX_ITEM_LEVEL && (items[evo.needs] ?? 0) > 0;
}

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
  primaryDamage: number;
  /** Speed (and so range) of aimed projectiles. */
  projectileSpeedMult: number;
  projectileCount: number;
  multishotTotalArcRad: number;
  pierce: number;
  /** Extra enemies that Ordonanța (weaponPierce) and the homing coins and butterflies (homingPierce) go through. */
  weaponPierce: number;
  homingPierce: number;
  /** Moțiune Explozivă: seconds between blasts (0 = no blasts), their damage and reach. */
  explodeEvery: number;
  explodeDamage: number;
  explodeRadius: number;
  /** Radius multiplier for everything that covers an area. */
  areaMult: number;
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
  maxHp: number;
  hpRegen: number;
  magnetRadius: number;
  /** Survives one lethal blow per stage. */
  immunity: boolean;
  lvlMult: number;
  bancomatInterval: number;
  bancomatCount: number;
  bancomatDamage: number;
  tornadoCount: number;
  tornadoDamage: number;
  tornadoRadius: number;
  tornadoSpinSpeed: number;
  tornadoTick: number;
  fluturiInterval: number;
  fluturiCount: number;
  fluturiDamage: number;
  plicInterval: number;
  plicCount: number;
  plicDamage: number;
  ordonantaInterval: number;
  ordonantaCount: number;
  ordonantaDamage: number;
  /** Evolved: the volley covers the full circle. */
  ordonantaFullCircle: boolean;
  valizaCount: number;
  valizaDamage: number;
  valizaSpinSpeed: number;
  /** Seconds before the same briefcase can hit the same enemy again. */
  valizaHitEvery: number;
  /** Evolved: every other briefcase flies on a second, wider orbit. */
  valizaTwoOrbits: boolean;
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
const clampLv = (v: number | undefined): number => Math.max(0, Math.min(EVOLVED_LEVEL, Math.floor(v ?? 0)));

// Index = item level; the last entry is the evolved weapon
const VALIZA_COUNTS = [0, 2, 3, 4, 4, 5, 8] as const;
const TORNADA_COUNTS = [0, 1, 2, 3, 4, 4, 6] as const;
const BANCOMAT_COUNTS = [0, 1, 1, 2, 2, 4, 8] as const;
const FLUTURI_COUNTS = [0, 3, 4, 5, 6, 8, 16] as const;
const PLIC_COUNTS = [0, 1, 1, 2, 2, 3, 4] as const;
const ORDONANTA_COUNTS = [0, 3, 4, 5, 6, 7, 16] as const;
const MICROFON_TARGETS = [0, 2, 3, 4, 5, 6, 12] as const;
/** Lightning stun at Lv 1+, 3+ and 5+. */
const MICROFON_STUN = [0.35, 0.45, 0.6] as const;
const SARMA_COUNTS = [0, 1, 1, 2, 2, 3, 4] as const;
const CORUPTIA_RADII = [0, 3.6, 4.1, 4.7, 5.2, 6, 7.5] as const;
const CORUPTIA_INTERVALS = [0, 0.42, 0.39, 0.34, 0.3, 0.24, 0.2] as const;
const SARMA_RADII = [0, 2.8, 3.1, 3.4, 3.8, 4.4, 5.2] as const;

/** Weapon damage: [at Lv 1, added per level]. Evolving multiplies the Lv 5 value by EVOLVED_DMG_MULT. */
const WEAPON_DAMAGE = {
  bancomat: [30, 10],
  tornada: [54, 24],
  fluturi: [22, 6],
  plic: [34, 8],
  ordonanta: [38, 13],
  valiza: [60, 22],
  microfon: [40, 12],
  sarma: [22, 5],
  coruptia: [8, 2.5],
} as const;

// Passives work on the whole arsenal. Index = passive level.
const HASTE = [1, 1.1, 1.2, 1.3, 1.4, 1.6] as const;
const PIERCE = [0, 1, 1, 2, 2, 3] as const;
const HOMING_PIERCE = [0, 0, 0, 1, 1, 1] as const;
/** A projectile loses strength with every enemy it goes through. */
export const PIERCE_FALLOFF = 0.7;
/** On a timer rather than per hit: otherwise weapons that hit whole crowds would explode dozens of times at once. */
const EXPLODE_EVERY = [0, 0.5, 0.42, 0.34, 0.27, 0.2] as const;
const EXPLODE_DAMAGE = [0, 33, 42, 51, 60, 72] as const;
const SPECIAL_CD = [1, 0.94, 0.88, 0.82, 0.76, 0.65] as const;
/** Extra projectiles from Amendament Multiplu: many for light weapons, few for heavy ones. */
const EXTRA_SHOTS = {
  light: [0, 1, 1, 2, 2, 3],
  swarm: [0, 1, 2, 3, 4, 5],
  heavy: [0, 0, 1, 1, 1, 2],
} as const;

const EVOLVED_BONUS = `+${Math.round((EVOLVED_DMG_MULT - 1) * 100)}% dmg`;

/** A Lv 5 weapon plus its paired passive (any level) turns into a super-weapon. */
export const EVOLUTIONS: Partial<Record<ItemId, EvolutionDef>> = {
  plic: { name: "Dosarul Penal", icon: "🗂️", needs: "pierce", description: `${PLIC_COUNTS[6]} dosare grele în evantai care străpung tot, ${EVOLVED_BONUS}.` },
  ordonanta: { name: "OUG la Miezul Nopții", icon: "🌙", needs: "cadenta", description: `${ORDONANTA_COUNTS[6]} ordonanțe în toate direcțiile, mai des, ${EVOLVED_BONUS}.` },
  valiza: { name: "Fuga din Țară", icon: "🛫", needs: "viteza", description: `${VALIZA_COUNTS[6]} valize pe două orbite, ${EVOLVED_BONUS}.` },
  tornada: { name: "Uraganul Electoral", icon: "🌊", needs: "megafon", description: `${TORNADA_COUNTS[6]} tornade late care mătură tot ecranul, ${EVOLVED_BONUS}.` },
  bancomat: { name: "Bancomatul fără Fund", icon: "🎰", needs: "multishot", description: `${BANCOMAT_COUNTS[6]} monede ghidate pe salvă, ${EVOLVED_BONUS}.` },
  fluturi: { name: "Roiul Haosului", icon: "🐝", needs: "vitalitate", description: `${FLUTURI_COUNTS[6]} fluturi ghidați pe val, mai des, ${EVOLVED_BONUS}.` },
  microfon: { name: "Direct din Studio", icon: "📡", needs: "megafon", description: `Fulgeră ${MICROFON_TARGETS[6]} inamici deodată, ${EVOLVED_BONUS}.` },
  sarma: { name: "Nunta de Stat", icon: "🎂", needs: "explosive", description: `${SARMA_COUNTS[6]} oale uriașe pe salvă (rază ${SARMA_RADII[6]} u), ${EVOLVED_BONUS}.` },
  coruptia: { name: "Statul Paralel", icon: "🕸️", needs: "vitalitate", description: `Norul acoperă ${CORUPTIA_RADII[6]} u și arde mai des, ${EVOLVED_BONUS}.` },
};

const lvl5 = (n: number): number => Math.min(n, MAX_ITEM_LEVEL);

export function computePlayerStats(
  items: Record<ItemId, number>,
  teamLevel: number,
  characterId: CharacterId = "sosoaca",
  promises: readonly PromiseId[] = [],
  platform: PlatformId | null = null,
  law: LawId | null = null,
): ComputedPlayerStats {
  const char = CHARACTERS[characterId];
  const mods = promiseMods(promises);
  const signed = lawMods(law);
  const lvlMult = 1 + Math.max(0, teamLevel - 1) * 0.06;

  const nCad = lvl5(clampLv(items.cadenta));
  const nMulti = lvl5(clampLv(items.multishot));
  const nPierce = lvl5(clampLv(items.pierce));
  const nExp = lvl5(clampLv(items.explosive));
  const nVit = lvl5(clampLv(items.vitalitate));
  const nViteza = lvl5(clampLv(items.viteza));
  const nMega = lvl5(clampLv(items.megafon));
  const nBanc = clampLv(items.bancomat);
  const nTorn = clampLv(items.tornada);
  const nFlut = clampLv(items.fluturi);
  const nPlic = clampLv(items.plic);
  const nOug = clampLv(items.ordonanta);
  const nValiza = clampLv(items.valiza);
  const nMic = clampLv(items.microfon);
  const nSarma = clampLv(items.sarma);
  const nCorupt = clampLv(items.coruptia);

  // What the passives give to every weapon
  const haste = HASTE[nCad]!;
  const areaMult = 1 + 0.07 * nMega;
  const spin = 1 + 0.08 * nViteza;
  const damageMult = (1 + 0.05 * nPierce) * lvlMult;
  const weaponDmg = (id: keyof typeof WEAPON_DAMAGE, n: number): number => {
    const [base, step] = WEAPON_DAMAGE[id];
    return n > 0 ? (base + step * (lvl5(n) - 1)) * damageMult * (n >= EVOLVED_LEVEL ? EVOLVED_DMG_MULT : 1) : 0;
  };
  const every = (n: number, base: number, step: number): number => (n > 0 ? (base - step * (n - 1)) / haste : 0);
  const shots = (counts: readonly number[], n: number, extra: readonly number[]): number => (n > 0 ? counts[n]! + extra[nMulti]! : 0);

  const projectileCount = 1 + EXTRA_SHOTS.light[nMulti]!;
  const multishotTotalArcRad = projectileCount > 1 ? Math.min(MAX_ARC_RAD, ((projectileCount - 1) * 6 * Math.PI) / 180) : 0;

  const specialRadiusMult = 1 + 0.12 * nMega;
  const specialDmgMult = (1 + 0.15 * nMega + (nMega >= 5 ? 0.25 : 0)) * (1 + Math.max(0, teamLevel - 1) * 0.12);

  return {
    primaryRate: char.primary.rate * haste,
    primaryDamage: char.primary.damage * char.primaryDamageMult * damageMult,
    projectileSpeedMult: 1 + 0.04 * nViteza,
    projectileCount,
    multishotTotalArcRad,
    pierce: char.primary.basePierce + PIERCE[nPierce]!,
    weaponPierce: PIERCE[nPierce]!,
    homingPierce: HOMING_PIERCE[nPierce]!,
    explodeEvery: EXPLODE_EVERY[nExp]!,
    explodeDamage: EXPLODE_DAMAGE[nExp]! * damageMult,
    explodeRadius: 2.6 * areaMult,
    areaMult,
    moveSpeed: char.moveSpeed * (1 + 0.07 * nViteza + (nViteza >= 5 ? 0.05 : 0)) * mods.moveSpeed * (platform === "fugar" ? FUGAR_SPEED_MULT : 1) * signed.moveSpeed,
    dashCooldown: 1.65 * (1 - 0.08 * nViteza) * mods.dashCooldown * signed.cooldown,
    dodgeInvulnBonus: nViteza >= 3 ? 0.06 : 0,
    specialCooldown: char.special.cooldown * SPECIAL_CD[nMega]! * signed.cooldown,
    specialRadius: char.special.radius * specialRadiusMult,
    specialDamage: char.special.damage * specialDmgMult,
    specialRadiusMult,
    specialDmgMult,
    specialStunMult: nMega >= 3 ? 1.25 : 1.0,
    specialHealMult: nMega >= 3 ? 1.25 : 1.0,
    maxHp: Math.round((char.maxHp + 22 * nVit + (nVit >= 5 ? 30 : 0) + (platform === "baie" ? 40 : 0)) * mods.maxHp),
    hpRegen: 0.3 + 0.4 * nVit + mods.regen + signed.regen,
    magnetRadius: 4.5 * char.magnetMult * (1 + 0.18 * nVit),
    immunity: nVit >= 5,
    lvlMult,
    bancomatInterval: every(nBanc, 1.8, 0.22),
    bancomatCount: shots(BANCOMAT_COUNTS, nBanc, EXTRA_SHOTS.light),
    bancomatDamage: weaponDmg("bancomat", nBanc),
    tornadoCount: shots(TORNADA_COUNTS, nTorn, EXTRA_SHOTS.heavy),
    tornadoDamage: weaponDmg("tornada", nTorn),
    tornadoRadius: (nTorn >= EVOLVED_LEVEL ? 3.4 : nTorn >= 5 ? 2.5 : 2.3) * areaMult,
    tornadoSpinSpeed: 1.75 * spin,
    tornadoTick: 0.4 / (haste * spin),
    fluturiInterval: every(nFlut, 3.2, 0.3),
    fluturiCount: shots(FLUTURI_COUNTS, nFlut, EXTRA_SHOTS.swarm),
    fluturiDamage: weaponDmg("fluturi", nFlut),
    plicInterval: every(nPlic, 1.55, 0.16),
    plicCount: shots(PLIC_COUNTS, nPlic, EXTRA_SHOTS.heavy),
    plicDamage: weaponDmg("plic", nPlic),
    ordonantaInterval: every(nOug, 2.2, 0.22),
    ordonantaCount: shots(ORDONANTA_COUNTS, nOug, EXTRA_SHOTS.swarm),
    ordonantaDamage: weaponDmg("ordonanta", nOug),
    ordonantaFullCircle: nOug >= EVOLVED_LEVEL,
    valizaCount: shots(VALIZA_COUNTS, nValiza, EXTRA_SHOTS.light),
    valizaDamage: weaponDmg("valiza", nValiza),
    valizaSpinSpeed: (nValiza >= 5 ? 5.4 : nValiza >= 3 ? 4.4 : 3.6) * spin,
    valizaHitEvery: 0.42 / (haste * spin),
    valizaTwoOrbits: nValiza >= EVOLVED_LEVEL,
    microfonInterval: every(nMic, 2.0, 0.2),
    microfonTargets: shots(MICROFON_TARGETS, nMic, EXTRA_SHOTS.light),
    microfonDamage: weaponDmg("microfon", nMic),
    microfonStun: MICROFON_STUN[nMic >= 5 ? 2 : nMic >= 3 ? 1 : 0],
    sarmaInterval: every(nSarma, 2.5, 0.22),
    sarmaCount: shots(SARMA_COUNTS, nSarma, EXTRA_SHOTS.heavy),
    sarmaDamage: weaponDmg("sarma", nSarma),
    sarmaRadius: SARMA_RADII[nSarma]! * areaMult,
    coruptiaRadius: CORUPTIA_RADII[nCorupt]! * areaMult,
    // One cloud cannot be multiplied, so Amendament Multiplu thickens it instead
    coruptiaDamage: weaponDmg("coruptia", nCorupt) * (1 + 0.08 * nMulti),
    coruptiaInterval: CORUPTIA_INTERVALS[nCorupt]! / haste,
    coruptiaKnockback: 2.5,
  };
}

/** Stats of a player in the current run (promises and platform included). */
export function playerStats(
  state: Pick<RunState, "teamLevel" | "promises">,
  p: Pick<PlayerState, "items" | "characterId" | "platform" | "law">,
): ComputedPlayerStats {
  return computePlayerStats(p.items, state.teamLevel, p.characterId, state.promises, p.platform, p.law);
}

const MULTISHOT_TEXT = [
  "",
  "+1 la focul principal, monede, valize, fulgere, fluturi și OUG-uri.",
  "+1 și la armele grele: plicuri, oale, tornade.",
  "+2 la armele ușoare; fluturii și OUG-urile primesc +3.",
  "Fluturii și OUG-urile primesc +4.",
  "+3 la armele ușoare, +2 la cele grele, +5 la fluturi și OUG-uri.",
] as const;

export function describeLevel(itemId: ItemId, nextLevel: number): { summary: string; milestone?: string } {
  const lv = clampLv(nextLevel);
  if (lv >= EVOLVED_LEVEL) {
    const evo = EVOLUTIONS[itemId];
    if (evo) return { summary: evo.description, milestone: `EVOLUȚIE: ${evo.name}` };
  }
  switch (itemId) {
    case "cadenta":
      return {
        summary: `Toate armele trag cu ${Math.round((HASTE[lv]! - 1) * 100)}% mai repede.`,
        milestone: lv === 5 ? `MAX Lv 5: salt la +${Math.round((HASTE[5] - 1) * 100)}%` : undefined,
      };
    case "multishot":
      return {
        summary: MULTISHOT_TEXT[lv]!,
        milestone: lv === 3 ? "PRAG Lv 3: +2 la armele ușoare" : lv === 5 ? "MAX Lv 5: +3 la ușoare, +2 la grele" : undefined,
      };
    case "pierce":
      return {
        summary: `Focul principal și OUG-urile străpung încă ${PIERCE[lv]}; toate armele au +${5 * lv}% damage.`,
        milestone: lv === 3 ? "PRAG Lv 3: străpung și monedele și fluturii" : lv === 5 ? "MAX Lv 5: străpung 3" : undefined,
      };
    case "explosive":
      return {
        summary: `La fiecare ${EXPLODE_EVERY[lv]} s, următoarea lovitură de armă explodează: ${EXPLODE_DAMAGE[lv]} damage în jur.`,
        milestone: lv === 5 ? `MAX Lv 5: ${Math.round(1 / EXPLODE_EVERY[5])} explozii pe secundă` : undefined,
      };
    case "viteza":
      return {
        summary: "+7% viteză, Dodge mai des; valizele, tornadele și proiectilele merg mai repede.",
        milestone: lv === 3 ? "PRAG Lv 3: Dodge te apără mai mult" : lv === 5 ? "MAX Lv 5: +40% viteză, Dodge la 1 s" : undefined,
      };
    case "megafon":
      return {
        summary: "Zonele și proiectilele sunt cu 7% mai mari; Speciala: +12% rază, +15% damage, mai des.",
        milestone: lv === 3 ? "PRAG Lv 3: +25% stun și heal la Specială" : lv === 5 ? "MAX Lv 5: Speciala la 65% din timp" : undefined,
      };
    case "vitalitate":
      return {
        summary: "+22 viață maximă, regenerare și magnet mai mare; te vindecă pe loc.",
        milestone: lv === 5 ? "MAX Lv 5: IMUNITATE, scapi o dată pe etapă de moarte" : undefined,
      };
    case "plic":
      return {
        summary: `${PLIC_COUNTS[lv]! > 1 ? `${PLIC_COUNTS[lv]} plicuri care străpung` : "Un plic care străpunge"} tot spre cursor, +${WEAPON_DAMAGE.plic[1]} dmg, mai rapid.`,
        milestone: lv === 3 ? "PRAG Lv 3: 2 plicuri simultan" : lv === 5 ? "MAX Lv 5: 3 plicuri rapide în salvă" : undefined,
      };
    case "ordonanta":
      return {
        summary: `Evantai de ${ORDONANTA_COUNTS[lv]} OUG-uri cu knockback, +${WEAPON_DAMAGE.ordonanta[1]} dmg, mai rapid.`,
        milestone: lv === 3 ? "PRAG Lv 3: 5 OUG-uri & CD redus" : lv === 5 ? "MAX Lv 5: 7 OUG-uri în evantai complet" : undefined,
      };
    case "valiza":
      return {
        summary: `${VALIZA_COUNTS[lv]} valize diplomatice orbitale (+${WEAPON_DAMAGE.valiza[1]} dmg/valiză).`,
        milestone: lv === 3 ? "PRAG Lv 3: 4 valize & rotație rapidă" : lv === 5 ? "MAX Lv 5: 5 valize turbo-rotative" : undefined,
      };
    case "tornada":
      return {
        summary: `${TORNADA_COUNTS[lv]! > 1 ? `${TORNADA_COUNTS[lv]} tornade de nisip se rotesc` : "O tornadă de nisip se rotește"} în jurul tău (+${WEAPON_DAMAGE.tornada[1]} dmg/tick).`,
        milestone: lv === 3 ? "PRAG Lv 3: 3 tornade simultane" : lv === 5 ? "MAX Lv 5: rază măturare mărită la 2.5 u" : undefined,
      };
    case "bancomat":
      return {
        summary: `Trage ${BANCOMAT_COUNTS[lv]! > 1 ? `${BANCOMAT_COUNTS[lv]} monede ghidate` : "o monedă ghidată"} (+${WEAPON_DAMAGE.bancomat[1]} dmg, mai rapid).`,
        milestone: lv === 3 ? "PRAG Lv 3: 2 monede pe salvă" : lv === 5 ? "MAX Lv 5: 4 monede rapide ghidate" : undefined,
      };
    case "fluturi":
      return {
        summary: `Eliberează ${FLUTURI_COUNTS[lv]} fluturi luminoși ghidați (+${WEAPON_DAMAGE.fluturi[1]} dmg).`,
        milestone: lv === 3 ? "PRAG Lv 3: 5 fluturi & CD redus" : lv === 5 ? "MAX Lv 5: 8 fluturi în roi" : undefined,
      };
    case "microfon":
      return {
        summary: `Fulgeră ${MICROFON_TARGETS[lv]} inamici apropiați (+${WEAPON_DAMAGE.microfon[1]} dmg, stun).`,
        milestone: lv === 3 ? `PRAG Lv 3: stun mărit la ${MICROFON_STUN[1]} s` : lv === 5 ? `MAX Lv 5: ${MICROFON_TARGETS[5]} ținte & stun ${MICROFON_STUN[2]} s` : undefined,
      };
    case "sarma":
      return {
        summary: `Aruncă ${SARMA_COUNTS[lv]! > 1 ? `${SARMA_COUNTS[lv]} oale` : "o oală"} cu sarmale (rază ${SARMA_RADII[lv]} u, +${WEAPON_DAMAGE.sarma[1]} dmg).`,
        milestone: lv === 3 ? "PRAG Lv 3: 2 oale pe salvă" : lv === 5 ? `MAX Lv 5: ${SARMA_COUNTS[5]} oale & rază ${SARMA_RADII[5]} u` : undefined,
      };
    case "coruptia":
      return {
        summary: `Aură toxică rază ${CORUPTIA_RADII[lv]} u, tick la ${CORUPTIA_INTERVALS[lv]} s (+${WEAPON_DAMAGE.coruptia[1]} dmg).`,
        milestone: lv === 3 ? `PRAG Lv 3: rază ${CORUPTIA_RADII[3]} u` : lv === 5 ? `MAX Lv 5: rază ${CORUPTIA_RADII[5]} u, arde la ${CORUPTIA_INTERVALS[5]} s` : undefined,
      };
  }
}

export interface ChoicePoolPlayer {
  items: Record<ItemId, number>;
  platform?: PlatformId | null;
  law?: LawId | null;
}

export function isChoiceEligible(player: ChoicePoolPlayer, choice: UpgradeChoice): boolean {
  if (choice.kind === "reserve") return true;
  if (choice.kind === "platform") return !player.platform;
  if (choice.kind === "law" || choice.kind === "metro" || choice.kind === "keep") return true;
  // An evolved weapon stays with whoever has the passive it needs
  if (choice.kind === "swap") return player.items[choice.from] > 0 && player.items[choice.from] <= MAX_ITEM_LEVEL && player.items[choice.to] === 0;
  if (choice.kind === "evolve") return canEvolve(player.items, choice.itemId);
  return isItemEligible(player.items, choice.itemId);
}

function buildWeightedCandidates(player: ChoicePoolPlayer): { itemId: ItemId; weight: number }[] {
  const out: { itemId: ItemId; weight: number }[] = [];
  for (let i = 0; i < ITEMS.length; i++) {
    const item = ITEMS[i]!;
    if (!isItemEligible(player.items, item.id)) continue;
    const owned = (player.items[item.id] ?? 0) > 0;
    out.push({ itemId: item.id, weight: owned ? 2.4 : 1.0 });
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

/**
 * Draws 1–3 distinct weighted upgrades. A weapon ready to evolve always takes the first card; pads with 1 reserve if < 3.
 * What is on the cards of `instead` comes back only when there is nothing else to deal.
 */
export function rollUpgradeChoices(rng: () => number, player: ChoicePoolPlayer, instead: readonly UpgradeChoice[] = []): UpgradeChoice[] {
  const onTable = (id: ItemId): boolean => instead.some((c) => c.kind === "item" && c.itemId === id);
  const all = buildWeightedCandidates(player);
  const fresh = all.filter((c) => !onTable(c.itemId));
  const seen = all.filter((c) => onTable(c.itemId));
  const picked: UpgradeChoice[] = [];
  const ready = ITEMS.filter((item) => canEvolve(player.items, item.id));
  if (ready.length > 0) picked.push({ kind: "evolve", itemId: ready[Math.floor(rng() * ready.length)]!.id });
  for (const from of [fresh, seen]) {
    while (picked.length < 3 && from.length > 0) {
      picked.push({ kind: "item", itemId: from.splice(pickWeightedIndex(from, rng), 1)[0]!.itemId });
    }
  }

  if (picked.length < 3) {
    picked.push({ kind: "reserve" });
  }
  return picked;
}

/** Same draw as a level-up, but every item card is worth 2 levels (chests and Redactor-Șef drops). */
export function rollChestChoices(rng: () => number, player: ChoicePoolPlayer, instead?: readonly UpgradeChoice[]): UpgradeChoice[] {
  return rollUpgradeChoices(rng, player, instead).map((c) => (c.kind === "item" ? { ...c, levels: 2 as const } : c));
}

export function isChestHand(hand: readonly UpgradeChoice[]): boolean {
  return hand.some((c) => c.kind === "item" && c.levels === 2);
}

/** A new hand in place of this one, worth as much. */
export function dealAgain(rng: () => number, player: ChoicePoolPlayer, hand: readonly UpgradeChoice[]): UpgradeChoice[] {
  return (isChestHand(hand) ? rollChestChoices : rollUpgradeChoices)(rng, player, hand);
}

/** Names a hand by its cards: a request that arrives late must not touch the next one. */
export function handKey(hand: readonly UpgradeChoice[]): string {
  return hand.map((c) => ("itemId" in c ? `${c.kind}:${c.itemId}` : c.kind)).join(",");
}

export function levelAfterPick(items: Record<ItemId, number>, choice: Extract<UpgradeChoice, { itemId: ItemId }>): number {
  if (choice.kind === "evolve") return EVOLVED_LEVEL;
  return Math.min(MAX_ITEM_LEVEL, (items[choice.itemId] ?? 0) + (choice.levels ?? 1));
}
