import type { ItemId, SynergyId } from "./types";

export interface SynergyDef {
  id: SynergyId;
  name: string;
  icon: string;
  accent: string;
  requires: [ItemId, ItemId];
  description: string;
}

/** Both items of a pair need this level; the Duo then unlocks by itself, without costing a pick. */
export const DUO_LEVEL = 2;
/** Corupția aura radius multiplier from Scutul Privilegiaților. */
export const SCUT_RADIUS_MULT = 1.4;

export const SYNERGIES: readonly SynergyDef[] = [
  {
    id: "mita_sistemica",
    name: "Mită Sistemică",
    icon: "☣️",
    accent: "#b5ff5c",
    requires: ["coruptia", "plic"],
    description: "Plicurile care lovesc un inamic corupt lasă un nor toxic uriaș (rază 4 u, 3.5 s).",
  },
  {
    id: "breaking_news",
    name: "Talk-show de Noapte",
    icon: "📺",
    accent: "#ff70d9",
    requires: ["ordonanta", "microfon"],
    description: "La fiecare al 2-lea evantai OUG, 5 fulgere de Microfon lovesc și amețesc inamicii apropiați.",
  },
  {
    id: "cont_offshore",
    name: "Cont Offshore",
    icon: "🏝️",
    accent: "#ffd75e",
    requires: ["valiza", "bancomat"],
    description: "Valizele scuipă o ploaie de monede ghidate: aproape la fiecare lovitură, cu +60% damage.",
  },
  {
    id: "furtuna_electorala",
    name: "Furtună Electorală",
    icon: "🌀",
    accent: "#d58cff",
    requires: ["tornada", "fluturi"],
    description: "La fiecare 1.6 s, fiecare tornadă eliberează 4 fluturi ghidați, cu +30% damage.",
  },
  {
    id: "banchet_de_criza",
    name: "Banchet de Criză",
    icon: "🍲",
    accent: "#ff7b47",
    requires: ["sarma", "explosive"],
    description: "Oala cu sarmale are +60% rază și detonează 5 explozii secundare în jur.",
  },
  {
    id: "scutul_privilegiatilor",
    name: "Scutul Privilegiaților",
    icon: "👑",
    accent: "#70f5b5",
    requires: ["coruptia", "vitalitate"],
    description: "Corupția are +40% rază și +60% dmg, iar fiecare inamic doborât în ea te vindecă (cel mult 8 pe secundă).",
  },
  {
    id: "ploaie_de_amendamente",
    name: "Ploaie de Amendamente",
    icon: "🎯",
    accent: "#8ad4ff",
    requires: ["multishot", "pierce"],
    description: "Focul principal urmărește singur inamicii și are +60% damage.",
  },
  {
    id: "coloana_oficiala",
    name: "Coloana Oficială",
    icon: "🚓",
    accent: "#7ea8ff",
    requires: ["viteza", "cadenta"],
    description: "După fiecare Dodge, cât timp se reîncarcă, tragi de 2× mai repede.",
  },
  {
    id: "miting_fulger",
    name: "Miting Fulger",
    icon: "⚡",
    accent: "#ff8fb8",
    requires: ["megafon", "microfon"],
    description: "Fiecare inamic doborât scurtează cu 0.3 s reîncărcarea Specialei.",
  },
] as const;

export const SYNERGY_MAP: Record<SynergyId, SynergyDef> = Object.fromEntries(SYNERGIES.map((s) => [s.id, s])) as Record<
  SynergyId,
  SynergyDef
>;

export function hasSynergy(owned: readonly SynergyId[], id: SynergyId): boolean {
  return owned.includes(id);
}

export function eligibleSynergies(items: Record<ItemId, number>, owned: readonly SynergyId[]): SynergyId[] {
  const out: SynergyId[] = [];
  for (let i = 0; i < SYNERGIES.length; i++) {
    const syn = SYNERGIES[i]!;
    if (owned.includes(syn.id)) continue;
    const [a, b] = syn.requires;
    if ((items[a] ?? 0) >= DUO_LEVEL && (items[b] ?? 0) >= DUO_LEVEL) {
      out.push(syn.id);
    }
  }
  return out;
}

/** The Duo that raising `itemId` to `nextLevel` would unlock right away, if any (used as a hint on the card). */
export function duoCompletedBy(
  items: Record<ItemId, number>,
  owned: readonly SynergyId[],
  itemId: ItemId,
  nextLevel: number,
): SynergyDef | null {
  const after = { ...items, [itemId]: nextLevel };
  const id = eligibleSynergies(after, owned).find((sid) => SYNERGY_MAP[sid].requires.includes(itemId));
  return id ? SYNERGY_MAP[id] : null;
}
