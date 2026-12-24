import { ITEMS, isItemEligible } from "./items";
import type { PlayerState } from "./types";

/**
 * Șpaga: gold buys other cards. Every one makes the next more expensive for the rest of the run. The first for a hand is
 * safe; whoever insists on the same hand risks a flagrant, which takes all their gold and sends the winged handcuffs.
 */

export const BRIBE_STEP = 150;
/** The risk of the first, second, third... bribe for the same hand. */
const RISK = [0, 0.25, 0.5, 0.75] as const;
export const FLAGRANT_CUFFS = 3;
export const FLAGRANT_DISTANCE = 14;

export function bribePrice(p: Pick<PlayerState, "bribes">): number {
  return BRIBE_STEP * (p.bribes + 1);
}

export function bribeRisk(p: Pick<PlayerState, "insisted">): number {
  return RISK[Math.min(p.insisted, RISK.length - 1)]!;
}

/** Only upgrades can be exchanged, and only while there is something else left to deal. */
export function canBribe(p: Pick<PlayerState, "items" | "pendingLevelUps" | "caught">): boolean {
  if (p.caught) return false;
  const shown = (p.pendingLevelUps[0] ?? []).flatMap((c) => (c.kind === "item" ? [c.itemId] : []));
  return shown.length > 0 && ITEMS.some((item) => !shown.includes(item.id) && isItemEligible(p.items, item.id));
}
