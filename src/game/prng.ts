/**
 * Deterministic PRNG and spatial hashing for Politicians Heaven.
 * Pure TypeScript — zero Three.js or DOM dependencies so Stage 2 server/ reuses it verbatim.
 */

const DEFAULT_SEED = 20261217;

/**
 * Normalizes any user seed (number, integer string, Unicode string, empty/undefined)
 * into a deterministic non-zero unsigned 32-bit integer in [1, 0xffffffff].
 */
export function normalizeSeed(input: string | number | undefined): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return DEFAULT_SEED;
    const u = Math.trunc(input) >>> 0;
    return u === 0 ? DEFAULT_SEED : u;
  }
  const trimmed = (input ?? "").trim();
  if (!trimmed) return DEFAULT_SEED;
  if (/^-?\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed)) {
      const u = parsed >>> 0;
      return u === 0 ? DEFAULT_SEED : u;
    }
  }
  // FNV-1a 32-bit over UTF-16 code units (deterministic across locales & engines)
  let h = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i++) {
    h ^= trimmed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h === 0 ? DEFAULT_SEED : h;
}

/** Mulberry32 deterministic PRNG returning floats in [0, 1). */
export function createRng(seed: number): () => number {
  let state = (seed >>> 0) || DEFAULT_SEED;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

export function randInt(rng: () => number, minInclusive: number, maxInclusive: number): number {
  return minInclusive + Math.floor(rng() * (maxInclusive - minInclusive + 1));
}

/** Avalanche-mixed deterministic uint32 hash for a chunk coordinate (cx, cz) and optional salt. */
export function hashChunk(worldSeed: number, cx: number, cz: number, salt = 0): number {
  let h = (worldSeed >>> 0) ^ Math.imul(cx | 0, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h ^= Math.imul(cz | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h === 0 ? 1 : h;
}
