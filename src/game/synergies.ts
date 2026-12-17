import type { ItemId, SynergyId } from "./types";

export interface SynergyDef {
  id: SynergyId;
  name: string;
  icon: string;
  accent: string;
  requires: [ItemId, ItemId];
  description: string;
}

export const SYNERGIES: readonly SynergyDef[] = [
  {
    id: "mita_sistemica",
    name: "Mită Sistemică",
    icon: "☣️",
    accent: "#b5ff5c",
    requires: ["coruptia", "plic"],
    description: "Plicurile care lovesc un inamic corupt lasă un nor toxic (rază 2.6 u, 3 s).",
  },
  {
    id: "breaking_news",
    name: "Breaking News de Noapte",
    icon: "📺",
    accent: "#ff70d9",
    requires: ["ordonanta", "microfon"],
    description: "La fiecare al 3-lea evantai OUG, 2 fulgere de Microfon lovesc inamicii apropiați.",
  },
  {
    id: "cont_offshore",
    name: "Cont Offshore",
    icon: "🏝️",
    accent: "#ffd75e",
    requires: ["valiza", "bancomat"],
    description: "Valizele diplomatice scuipă câte o monedă aurie ghidată la fiecare lovitură.",
  },
  {
    id: "furtuna_electorala",
    name: "Furtună Electorală",
    icon: "🌀",
    accent: "#d58cff",
    requires: ["tornada", "fluturi"],
    description: "La fiecare 2.6 s, fiecare tornadă eliberează 2 fluturi luminoși ghidați.",
  },
  {
    id: "banchet_de_criza",
    name: "Banchet de Criză",
    icon: "🍲",
    accent: "#ff7b47",
    requires: ["sarma", "explosive"],
    description: "Oala cu sarmale are +35% rază și detonează 3 mini-explozii secundare în jur.",
  },
  {
    id: "scutul_privilegiatilor",
    name: "Scutul Privilegiaților",
    icon: "👑",
    accent: "#70f5b5",
    requires: ["coruptia", "vitalitate"],
    description: "Corupția are +18% rază, +25% dmg peste 75% HP și vindecă +2 HP/kill (max 6/s).",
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
    if ((items[a] ?? 0) >= 2 && (items[b] ?? 0) >= 2) {
      out.push(syn.id);
    }
  }
  return out;
}
