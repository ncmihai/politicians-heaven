import { describe, expect, it } from "vitest";
import { createRng, hashChunk, normalizeSeed, randRange } from "./prng";

describe("prng", () => {
  it("normalizes empty, whitespace, Unicode, zero, and negative seeds to valid non-zero uint32", () => {
    for (const raw of [undefined, "", "   ", 0, -42, "Șoșoacă!", "123456"]) {
      const s = normalizeSeed(raw);
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(1);
      expect(s).toBeLessThanOrEqual(0xffffffff);
    }
    expect(normalizeSeed("Șoșoacă!")).toBe(normalizeSeed("Șoșoacă!"));
    expect(normalizeSeed("123456")).toBe(normalizeSeed(123456));
  });

  it("produces deterministic sequences and distinct chunk hashes", () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
    expect(hashChunk(42, 1, 2)).toBe(hashChunk(42, 1, 2));
    expect(hashChunk(42, 1, 2)).not.toBe(hashChunk(42, 2, 1));
    expect(hashChunk(42, -1, 0)).not.toBe(hashChunk(42, 1, 0));
    const rng = createRng(7);
    const v = randRange(rng, 10, 20);
    expect(v).toBeGreaterThanOrEqual(10);
    expect(v).toBeLessThan(20);
  });
});
