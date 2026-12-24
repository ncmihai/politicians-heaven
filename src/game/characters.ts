import type { CharacterId, ProjectileKind, SoundName } from "./types";

/** Șoșoacă: seconds taken off the Megafon's recharge by every hit she takes. */
export const RAGE_PER_HIT = 1.5;
/** Vadim: how long the press he convinced fights for him, how many of them at once, and the HP each new one gives him. */
export const CONVINCED_SECONDS = 5;
export const MAX_CONVINCED = 4;
export const APPLAUSE_HP = 4;
/** Băsescu: lethal blows he survives per run, how long he is away, and the share of HP he comes back with (one more hit never kills him). */
export const SUSPENSIONS = 2;
export const SUSPENDED_SECONDS = 2.5;
export const SUSPENDED_HP_SHARE = 0.45;

const seconds = (v: number): string => `${String(v).replace(".", ",")} s`;

export interface PrimarySpec {
  name: string;
  icon: string;
  kind: ProjectileKind;
  rate: number;
  damage: number;
  speed: number;
  range: number;
  radius: number;
  knockback: number;
  stun: number;
  basePierce: number;
  splashRadius: number;
  splashRatio: number;
}

export type SpecialKind = "wave" | "cone" | "holy" | "whiskey";

export interface SpecialSpec {
  name: string;
  shortLabel: string;
  icon: string;
  kind: SpecialKind;
  cooldown: number;
  radius: number;
  damage: number;
  knockback: number;
  stun: number;
  heal: number;
  angleRad: number;
  sound: SoundName;
  callout: string;
}

/** What sets the character apart besides numbers. */
export interface TraitSpec {
  name: string;
  icon: string;
  text: string;
}

export interface CharacterDef {
  id: CharacterId;
  name: string;
  /** Printed on the election poster. */
  slogan: string;
  role: string;
  icon: string;
  accent: string;
  maxHp: number;
  moveSpeed: number;
  damageTakenMult: number;
  goldMult: number;
  /** What is in their pockets when the run starts. */
  startGold: number;
  magnetMult: number;
  primaryDamageMult: number;
  primary: PrimarySpec;
  special: SpecialSpec;
  trait: TraitSpec;
}

export const CHARACTER_ORDER: readonly CharacterId[] = ["sosoaca", "vadim", "basescu", "becali"] as const;

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  sosoaca: {
    id: "sosoaca",
    name: "Șoșoacă",
    slogan: "Dacă nu mă auziți, strig mai tare!",
    role: "Rezistă și vindecă",
    icon: "📢",
    accent: "#ffd166",
    maxHp: 130,
    moveSpeed: 10.0,
    damageTakenMult: 0.88,
    goldMult: 1.0,
    startGold: 0,
    magnetMult: 1.1,
    primaryDamageMult: 1.0,
    primary: {
      name: "Botniță de Câine",
      icon: "🦴",
      kind: "muzzle",
      rate: 3.0,
      damage: 17,
      speed: 28,
      range: 24,
      radius: 0.3,
      knockback: 4.5,
      stun: 0,
      basePierce: 0,
      splashRadius: 0,
      splashRatio: 0,
    },
    special: {
      name: "Megafonul",
      shortLabel: "Megafon",
      icon: "📢",
      kind: "wave",
      cooldown: 6.5,
      radius: 7.8,
      damage: 44,
      knockback: 14,
      stun: 0.85,
      heal: 9,
      angleRad: Math.PI * 2,
      sound: "shout",
      callout: "AAAAAAAA!",
    },
    trait: {
      name: "Se enervează ușor",
      icon: "😡",
      text: `Fiecare lovitură primită îi încarcă Megafonul cu ${seconds(RAGE_PER_HIT)}.`,
    },
  },
  vadim: {
    id: "vadim",
    name: "Vadim Tudor",
    slogan: "Eu vorbesc, voi votați!",
    role: "Ține hoarda în loc",
    icon: "📱",
    accent: "#ff595e",
    maxHp: 140,
    moveSpeed: 10.2,
    damageTakenMult: 0.95,
    goldMult: 1.0,
    startGold: 0,
    magnetMult: 1.0,
    primaryDamageMult: 1.0,
    primary: {
      name: "Nokia 1330 Negru",
      icon: "📱",
      kind: "nokia",
      rate: 2.6,
      damage: 25,
      speed: 29,
      range: 25,
      radius: 0.3,
      knockback: 6.5,
      stun: 0.2,
      basePierce: 0,
      splashRadius: 0,
      splashRatio: 0,
    },
    special: {
      name: "Tirada de Studio",
      shortLabel: "Tiradă",
      icon: "🎙️",
      kind: "cone",
      cooldown: 6.8,
      radius: 11.5,
      damage: 68,
      knockback: 13,
      stun: 0.9,
      heal: 0,
      angleRad: (76 * Math.PI) / 180,
      sound: "vadim",
      callout: "MEDICAMENTEEE!",
    },
    trait: {
      name: "Îi convinge",
      icon: "👏",
      text: `Presa care scapă cu viață din Tiradă trece de partea lui ${seconds(CONVINCED_SECONDS)}, cel mult ${MAX_CONVINCED} odată. Fiecare îl aplaudă: +${APPLAUSE_HP} viață.`,
    },
  },
  basescu: {
    id: "basescu",
    name: "Traian Băsescu",
    slogan: "M-au suspendat de două ori. Tot aici sunt!",
    role: "Lovește de departe",
    icon: "🥃",
    accent: "#4cc9f0",
    maxHp: 120,
    moveSpeed: 11.0,
    damageTakenMult: 1.0,
    goldMult: 1.0,
    startGold: 0,
    magnetMult: 1.0,
    primaryDamageMult: 1.15,
    primary: {
      name: "Pahare de Whiskey",
      icon: "🥃",
      kind: "whiskey",
      rate: 2.5,
      damage: 30,
      speed: 42,
      range: 34,
      radius: 0.26,
      knockback: 2.0,
      stun: 0,
      basePierce: 1,
      splashRadius: 0,
      splashRatio: 0,
    },
    special: {
      name: "Două Cuburi!",
      shortLabel: "2 Cuburi",
      icon: "🧊",
      kind: "whiskey",
      cooldown: 7.2,
      radius: 4.4,
      damage: 58,
      knockback: 5,
      stun: 0,
      heal: 0,
      angleRad: Math.PI * 2,
      sound: "basescu",
      callout: "DOUĂ CUBURI!",
    },
    trait: {
      name: "Suspendat de două ori",
      icon: "🗳️",
      text: `Primele ${SUSPENSIONS === 2 ? "două" : SUSPENSIONS} morți nu contează: ${seconds(SUSPENDED_SECONDS)} nu poate fi atins, apoi revine cu ${Math.round(SUSPENDED_HP_SHARE * 100)}% viață.`,
    },
  },
  becali: {
    id: "becali",
    name: "Gigi Becali",
    slogan: "Dau eu, că am de unde!",
    role: "Lovește în grup și vindecă",
    icon: "✝️",
    accent: "#ffe066",
    maxHp: 115,
    moveSpeed: 10.3,
    damageTakenMult: 0.95,
    goldMult: 1.2,
    startGold: 300,
    magnetMult: 1.0,
    primaryDamageMult: 1.0,
    primary: {
      name: "Cruciulițe Sfințite",
      icon: "✝️",
      kind: "cross",
      rate: 3.2,
      damage: 19,
      speed: 31,
      range: 26,
      radius: 0.28,
      knockback: 1.5,
      stun: 0,
      basePierce: 0,
      splashRadius: 1.8,
      splashRatio: 0.38,
    },
    special: {
      name: "Băi Hahalelor!",
      shortLabel: "Hahalelor",
      icon: "✨",
      kind: "holy",
      cooldown: 7.5,
      radius: 6.2,
      damage: 32,
      knockback: 9,
      stun: 0,
      heal: 4,
      angleRad: Math.PI * 2,
      sound: "becali",
      callout: "BĂI HAHALELOR!",
    },
    trait: {
      name: "Are bani",
      icon: "💰",
      text: "Pornește cu 300 de aur și culege cu 20% mai mult: cufere și șpăgi încă de la început.",
    },
  },
};
