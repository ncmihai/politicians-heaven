import { describe, expect, it } from "vitest";
import { MOODS, orderOf, type Mood } from "./band";
import { menu, midi, run, type Note } from "./tune";

/** Where each instrument can play. */
const RANGE: Partial<Record<Note["inst"], readonly [string, string]>> = { bass: ["E1", "G3"], rhodes: ["E2", "C6"], vibes: ["F3", "F6"], tambal: ["D2", "E6"], trumpet: ["E3", "C6"], bari: ["C1", "A4"], brass: ["C3", "F5"] };
/** What the tune is made of: C D Eb F# G A Bb, the scale of the lăutari. */
const SCALE = new Set([0, 2, 3, 6, 7, 9, 10]);

describe("render/music/tune", () => {
  it("reads notes", () => {
    expect(midi("A4")).toBe(69);
    expect(midi("C4")).toBe(60);
    expect(midi("F#2")).toBe(42);
    expect(midi("Bb1")).toBe(34);
    expect(() => midi("H2")).toThrow();
  });

  it("stays inside the part, and inside what each instrument can play", () => {
    for (const part of [menu(), run()]) {
      expect(part.length).toBeCloseTo(((part.bpm === 84 ? 16 : 32) * 4 * 60) / part.bpm, 5);
      for (const n of part.notes) {
        expect(n.at).toBeGreaterThanOrEqual(0);
        expect(n.at).toBeLessThan(part.length);
        expect(n.vel).toBeGreaterThan(0);
        expect(n.vel).toBeLessThanOrEqual(1);
        expect(part.mix[n.inst], n.inst).toBeDefined();
        const range = RANGE[n.inst];
        if (range) expect(n.pitch.length, n.inst).toBeGreaterThan(0);
        for (const m of n.pitch) {
          expect(m, n.inst).toBeGreaterThanOrEqual(midi(range![0]));
          expect(m, n.inst).toBeLessThanOrEqual(midi(range![1]));
        }
      }
      // In order, so that it can be played by going through it once
      expect(part.notes.every((n, i) => i === 0 || n.at >= part.notes[i - 1]!.at)).toBe(true);
    }
  });

  it("plays the same tune in the menu, in the chase and against a boss, on the scale of the lăutari", () => {
    const first = (notes: Note[], layer: Note["layer"]): number[] => notes.filter((n) => n.layer === layer && (n.inst === "trumpet" || n.inst === "vibes") && n.pitch.length === 1).slice(0, 40).map((n) => n.pitch[0]!);
    const chase = run().notes.filter((n) => n.layer === "fight" && n.inst === "trumpet" && n.turn === undefined).map((n) => n.pitch[0]!);
    const share = chase.filter((m) => SCALE.has(m % 12)).length / chase.length;
    expect(share).toBeGreaterThan(0.95);
    expect(chase.slice(0, 3)).toEqual(["G4", "F#4", "G4"].map(midi));
    expect(first(menu().notes, "theme").slice(0, 3)).toEqual(chase.slice(0, 3));
    expect(first(run().notes, "boss").slice(0, 3)).toEqual(chase.slice(0, 3));
  });

  it("has something to play in every mood, and every layer belongs to one", () => {
    const parts = { menu: menu(), run: run() };
    for (const [mood, { part, layers }] of Object.entries(MOODS) as [Mood, (typeof MOODS)[Mood]][]) {
      for (const layer of layers) expect(parts[part].notes.filter((n) => n.layer === layer).length, `${mood}: ${layer}`).toBeGreaterThan(20);
    }
    for (const [name, part] of Object.entries(parts)) {
      const used = new Set(Object.values(MOODS).filter((m) => m.part === name).flatMap((m) => m.layers));
      for (const n of part.notes) expect(used.has(n.layer), n.layer).toBe(true);
    }
  });

  it("needs few enough different sounds to have them ready in seconds", () => {
    const keys = new Set<string>();
    for (const part of [menu(), run()]) for (const n of part.notes) for (const m of n.inst === "brass" || !n.pitch.length ? [undefined] : n.pitch) keys.add(JSON.stringify(orderOf(n, m, n.pitch, part.bpm)));
    expect(keys.size).toBeLessThan(420);
  });
});
