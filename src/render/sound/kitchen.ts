import type { Wave } from "./dsp";
import { cook, cookBed, type BedId, type SoundId } from "./foley";
import * as band from "./instruments";

/** Instruments that can be asked for a note, and the room they play in. */
export type Player = "bass" | "rhodes" | "vibes" | "tambal" | "trumpet" | "bari" | "brass" | "brush" | "swirl" | "hat" | "kick" | "snare" | "ride" | "bongo" | "vinyl" | "room";

export type Order = { what: "sound"; id: SoundId; take: number } | { what: "bed"; id: BedId } | { what: "note"; by: Player; args: readonly unknown[] };

/** Makes what was asked for. Only the echo of the room has two channels. */
export function serve(order: Order): Wave[] {
  if (order.what === "sound") return [cook(order.id, order.take)];
  if (order.what === "bed") return [cookBed(order.id)];
  const made = (band[order.by] as (...args: readonly unknown[]) => Wave | [Wave, Wave])(...order.args);
  return Array.isArray(made) ? made : [made];
}
