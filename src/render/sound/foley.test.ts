import { describe, expect, it } from "vitest";
import { filt, loudness, noise, peakOf, rng, secs, shape, SR, type Wave } from "./dsp";
import { BEDS, cook, cookBed, RECIPES, type BedId, type SoundId } from "./foley";

const tone = (f: number, amp: number, seconds = 0.3): Wave => shape(secs(seconds), () => 1).map((_, i) => amp * Math.sin((2 * Math.PI * f * i) / SR)) as Wave;
const ids = Object.keys(RECIPES) as SoundId[];

describe("render/sound", () => {
  it("measures how loud a sound seems, not how high its peaks are", () => {
    const quiet = loudness(tone(1000, 0.1));
    expect(loudness(tone(1000, 0.2)) - quiet).toBeCloseTo(6.02, 1);
    // The ear hears little of a deep note
    expect(loudness(tone(40, 0.2))).toBeLessThan(loudness(tone(1000, 0.2)) - 2);
    // A short sound counts for its loudest moment, not for the silence after it
    const short = secs(1);
    short.set(tone(1000, 0.1, 0.12));
    expect(loudness(short)).toBeCloseTo(quiet, 0);
    expect(loudness(secs(0.01))).toBeLessThan(-100);
  });

  it("filters what it is asked to", () => {
    const hiss = noise(0.5, rng(1));
    expect(loudness(filt(hiss.slice() as Wave, "hp", 4000))).toBeGreaterThan(loudness(filt(hiss.slice() as Wave, "lp", 300)) + 10);
    expect(Array.from(noise(0.01, rng(5)))).toEqual(Array.from(noise(0.01, rng(5))));
  });

  it("makes every sound as loud as it was asked for, without clipping, and lets it end in silence", () => {
    for (const id of ids) {
      const { level, takes = 1 } = RECIPES[id];
      const wave = cook(id, takes - 1);
      expect(wave.every(Number.isFinite), id).toBe(true);
      expect(Math.abs(loudness(wave) - level), id).toBeLessThan(0.6);
      expect(peakOf(wave), id).toBeLessThan(0.98);
      expect(Math.abs(wave[wave.length - 1]!), id).toBeLessThan(0.0005);
      // Over soon: only the fanfares and the bells may take their time
      expect(wave.length / SR, id).toBeLessThan(RECIPES[id].tuned || RECIPES[id].solo ? 4 : 2.6);
    }
    // All of them are cooked here, one after another
  }, 20_000);

  it("never makes the same step, blow or fall twice in quite the same way", () => {
    for (const id of ["stepStone", "hitPhone", "throwMuzzle", "fallReporter", "blast"] as const) {
      const [a, b] = [cook(id, 0), cook(id, 1)];
      const n = Math.min(a.length, b.length);
      let same = 0;
      let all = 0;
      for (let i = 0; i < n; i++) {
        same += a[i]! * b[i]!;
        all += (a[i]! ** 2 + b[i]! ** 2) / 2;
      }
      expect(Math.abs(same / all), id).toBeLessThan(0.9);
      // but the same take is always the same
      expect(cook(id, 1).slice(0, 2000)).toEqual(b.slice(0, 2000));
    }
  });

  it("joins the ends of what never stops", () => {
    for (const id of Object.keys(BEDS) as BedId[]) {
      const bed = cookBed(id);
      expect(bed.every(Number.isFinite), id).toBe(true);
      // The jump over the seam is no bigger than those inside
      let step = 0;
      for (let i = 1; i < bed.length; i++) step = Math.max(step, Math.abs(bed[i]! - bed[i - 1]!));
      expect(Math.abs(bed[0]! - bed[bed.length - 1]!), id).toBeLessThanOrEqual(step);
    }
  });

  it("keeps what happens all the time under what you have to hear", () => {
    const level = (id: SoundId): number => RECIPES[id].level;
    for (const id of ["hitMuzzle", "hitPhone", "hitGlass", "hitCross", "hit", "throwMuzzle", "throwPhone", "coin", "stepStone", "stepGrass"] as const) {
      expect(level(id), id).toBeLessThan(level("aimPaparazzi") - 5);
      expect(level(id), id).toBeLessThan(level("fuse") - 5);
      expect(level(id), id).toBeLessThan(level("hurt") - 5);
    }
    // And the warnings are never dropped
    for (const id of ["aimPaparazzi", "aimCameraman", "aimEditor", "fuse", "hurt", "horn", "gavel", "charge", "rev"] as const) expect(RECIPES[id].must, id).toBe(true);
  });
});
