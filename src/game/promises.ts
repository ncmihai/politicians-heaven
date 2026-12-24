import type { PromiseId } from "./types";

export interface PromiseDef {
  id: PromiseId;
  name: string;
  icon: string;
  accent: string;
  good: string;
  bad: string;
}

/** Electoral promises offered between stages: each one is a team-wide boon with a price that lasts for the whole run. */
export const PROMISES: readonly PromiseDef[] = [
  { id: "pensii", name: "Dublez pensiile!", icon: "👵", accent: "#ffd166", good: "Aur dublu de la inamici", bad: "Inamicii lovesc cu 25% mai tare" },
  { id: "taxe", name: "Zero taxe!", icon: "🧾", accent: "#9ef08a", good: "Cufere cu 40% mai ieftine", bad: "Inamicii au cu 20% mai multă viață" },
  { id: "autostrazi", name: "Autostrăzi peste tot!", icon: "🛣️", accent: "#4cc9f0", good: "+20% viteză de mișcare", bad: "Inamicii aleargă cu 10% mai repede" },
  { id: "anticoruptie", name: "Anticorupție totală!", icon: "⚖️", accent: "#ff595e", good: "+30% damage la toate armele", bad: "−25% viață maximă" },
  { id: "aparat", name: "Tăiem din aparatul de stat!", icon: "✂️", accent: "#c77dff", good: "Cu 25% mai puțini inamici", bad: "Boșii au cu 40% mai multă viață" },
  { id: "spitale", name: "Spital în fiecare comună!", icon: "🏥", accent: "#52d17a", good: "+2 viață pe secundă", bad: "Dodge se reîncarcă cu 35% mai greu" },
] as const;

export const PROMISE_MAP: Record<PromiseId, PromiseDef> = Object.fromEntries(PROMISES.map((p) => [p.id, p])) as Record<
  PromiseId,
  PromiseDef
>;

export interface PromiseMods {
  gold: number;
  enemyDamage: number;
  chestCost: number;
  enemyHp: number;
  moveSpeed: number;
  enemySpeed: number;
  damage: number;
  maxHp: number;
  spawn: number;
  bossHp: number;
  regen: number;
  dashCooldown: number;
}

const NO_MODS: Readonly<PromiseMods> = {
  gold: 1,
  enemyDamage: 1,
  chestCost: 1,
  enemyHp: 1,
  moveSpeed: 1,
  enemySpeed: 1,
  damage: 1,
  maxHp: 1,
  spawn: 1,
  bossHp: 1,
  regen: 0,
  dashCooldown: 1,
};

const EFFECTS: Record<PromiseId, Partial<PromiseMods>> = {
  pensii: { gold: 2, enemyDamage: 1.25 },
  taxe: { chestCost: 0.6, enemyHp: 1.2 },
  autostrazi: { moveSpeed: 1.2, enemySpeed: 1.1 },
  anticoruptie: { damage: 1.3, maxHp: 0.75 },
  aparat: { spawn: 0.75, bossHp: 1.4 },
  spitale: { regen: 2, dashCooldown: 1.35 },
};

/** Every effect touches its own fields, so taking several promises never needs stacking rules. */
export function promiseMods(promises: readonly PromiseId[]): Readonly<PromiseMods> {
  if (promises.length === 0) return NO_MODS;
  const mods: PromiseMods = { ...NO_MODS };
  for (const id of promises) Object.assign(mods, EFFECTS[id]);
  return mods;
}

/** Up to 3 distinct promises the team has not made yet. */
export function rollPromiseOffer(rng: () => number, taken: readonly PromiseId[]): PromiseId[] {
  const pool = PROMISES.map((p) => p.id).filter((id) => !taken.includes(id));
  const out: PromiseId[] = [];
  while (out.length < 3 && pool.length > 0) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
  return out;
}
