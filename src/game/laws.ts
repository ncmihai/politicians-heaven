/** What you can sign at Palatul Victoria. Every one of them was a real law, or at least a real promise of one. */
export type LawId = "abuz" | "pensie" | "lacomie" | "plafon" | "recurs" | "trotineta";

export interface LawDef {
  id: LawId;
  name: string;
  icon: string;
  effect: string;
}

/** One hit every this many seconds does not count. */
export const LAW_FREE_HIT_SEC = 8;
export const LAW_PENSION = 1.6;
const GREED = 1.6;
const CAP = 0.65;
const SHORTER = 0.82;
const SCOOTER = 1.1;

export const LAWS: readonly LawDef[] = [
  { id: "abuz", name: "Ordonanța 13", icon: "🌙", effect: `Abuzul mic nu se mai pune: o lovitură la ${LAW_FREE_HIT_SEC} s nu te doare.` },
  { id: "pensie", name: "Pensie specială", icon: "💼", effect: `+${String(LAW_PENSION).replace(".", ",")} viață pe secundă, pe viață.` },
  { id: "lacomie", name: "Taxa pe lăcomie", icon: "🏦", effect: "Inamicii îți lasă cu 60% mai mult aur." },
  { id: "plafon", name: "Prețuri plafonate", icon: "🏷️", effect: "Cuferele costă cu 35% mai puțin." },
  { id: "recurs", name: "Recurs compensatoriu", icon: "⛓️", effect: "Pedepse mai scurte: Speciala și Dodge se încarcă cu 18% mai repede." },
  { id: "trotineta", name: "Legea trotinetelor", icon: "🛴", effect: "Mergi cu 10% mai repede, inclusiv pe trotuar." },
];

export const LAW_MAP = Object.fromEntries(LAWS.map((l) => [l.id, l])) as Record<LawId, LawDef>;

export interface LawMods {
  regen: number;
  gold: number;
  chestCost: number;
  cooldown: number;
  moveSpeed: number;
}

const NONE: LawMods = { regen: 0, gold: 1, chestCost: 1, cooldown: 1, moveSpeed: 1 };
const MODS: Partial<Record<LawId, LawMods>> = {
  pensie: { ...NONE, regen: LAW_PENSION },
  lacomie: { ...NONE, gold: GREED },
  plafon: { ...NONE, chestCost: CAP },
  recurs: { ...NONE, cooldown: SHORTER },
  trotineta: { ...NONE, moveSpeed: SCOOTER },
};

export function lawMods(law: LawId | null | undefined): LawMods {
  return (law && MODS[law]) || NONE;
}
