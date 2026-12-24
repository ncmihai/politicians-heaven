// The workbench: sound as numbers. Everything heard in the game is computed from here, in a thread of its own (worker.ts),
// the way Dragon Arena computes its instruments (src/music/instruments.js). No Web Audio, so it can be tested anywhere.

export type Wave = Float32Array<ArrayBuffer>;
/** A random number between -1 and 1. */
export type Dice = () => number;

export const SR = 44100;
const TAU = Math.PI * 2;

export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
/** Frequency of a MIDI note. */
export const hz = (note: number): number => 440 * 2 ** ((note - 69) / 12);

/** Always the same numbers for the same seed. */
export function rng(seed: number): Dice {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 2147483648 - 1;
  };
}

/** Somewhere between a and b. */
export const between = (r: Dice, a: number, b: number): number => a + ((b - a) * (r() + 1)) / 2;

export const secs = (s: number): Wave => new Float32Array(Math.max(1, Math.round(s * SR)));

type FilterKind = "lp" | "hp" | "bp" | "pk";

/** Low pass, high pass, band pass, or a lift (or cut) of `db` around `f`. Changes `x` and returns it. */
export function filt(x: Wave, kind: FilterKind, f: number, q = 0.707, db = 0): Wave {
  const w = (TAU * Math.min(f, SR * 0.48)) / SR;
  const c = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  const A = 10 ** (db / 40);
  let b0: number;
  let b1: number;
  let b2: number;
  let a0 = 1 + al;
  let a1 = -2 * c;
  let a2 = 1 - al;
  if (kind === "lp") {
    b1 = 1 - c;
    b0 = b2 = b1 / 2;
  } else if (kind === "hp") {
    b1 = -(1 + c);
    b0 = b2 = -b1 / 2;
  } else if (kind === "bp") {
    b0 = al;
    b1 = 0;
    b2 = -al;
  } else {
    b0 = 1 + al * A;
    b1 = a1;
    b2 = 1 - al * A;
    a0 = 1 + al / A;
    a2 = 1 - al / A;
  }
  b0 /= a0;
  b1 /= a0;
  b2 /= a0;
  a1 /= a0;
  a2 /= a0;
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < x.length; i++) {
    const u = x[i]!;
    const y = b0 * u + s1;
    s1 = b1 * u - a1 * y + s2;
    s2 = b2 * u - a2 * y;
    x[i] = y;
  }
  return x;
}

/** A filter whose frequency moves; `at(t)` tells where it is after t seconds. */
export function glide(x: Wave, kind: "lp" | "bp", at: (t: number) => number, q = 1): Wave {
  let low = 0;
  let band = 0;
  let g = 0;
  const k = 1 / q;
  for (let i = 0; i < x.length; i++) {
    if (i % 16 === 0) g = Math.tan((Math.PI * clamp(at(i / SR), 20, 16000)) / SR);
    const a1 = 1 / (1 + g * (g + k));
    const v3 = x[i]! - low;
    const v1 = a1 * (band + g * v3);
    const v2 = low + g * v1;
    band = 2 * v1 - band;
    low = 2 * v2 - low;
    x[i] = kind === "lp" ? v2 : v1 * k;
  }
  return x;
}

export function noise(s: number, r: Dice): Wave {
  const x = secs(s);
  for (let i = 0; i < x.length; i++) x[i] = r();
  return x;
}

/** Noise as the world makes it: as much in every octave, instead of a hiss. */
export function pink(s: number, r: Dice): Wave {
  const x = secs(s);
  let a = 0;
  let b = 0;
  let c = 0;
  for (let i = 0; i < x.length; i++) {
    const w = r();
    a = 0.99765 * a + w * 0.099046;
    b = 0.963 * b + w * 0.2965164;
    c = 0.57 * c + w * 1.0526913;
    x[i] = (a + b + c + w * 0.1848) * 0.3;
  }
  return x;
}

/** Adds `x` to `y`, `at` seconds in. */
export function add(y: Wave, x: Wave, gain = 1, at = 0): Wave {
  const from = Math.max(0, Math.round(at * SR));
  const n = Math.min(x.length, y.length - from);
  for (let i = 0; i < n; i++) y[i + from]! += x[i]! * gain;
  return y;
}

/** Multiplies by `gain(t)`. */
export function shape(x: Wave, gain: (t: number) => number): Wave {
  for (let i = 0; i < x.length; i++) x[i]! *= gain(i / SR);
  return x;
}

export function peakOf(x: Wave): number {
  let m = 1e-9;
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i]!);
    if (v > m) m = v;
  }
  return m;
}

export function level(x: Wave, peak: number): Wave {
  const g = peak / peakOf(x);
  for (let i = 0; i < x.length; i++) x[i]! *= g;
  return x;
}

/** Overloads a little, like tape: denser, and it stays audible on small speakers. */
export function drive(x: Wave, k: number): Wave {
  const n = Math.tanh(k);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i]! * k) / n;
  return x;
}

/** Silence at the end instead of a click. */
export function fadeEnd(x: Wave, s: number): Wave {
  const n = Math.min(x.length, Math.round(s * SR));
  for (let i = 0; i < n; i++) x[x.length - 1 - i]! *= i / n;
  return x;
}

/** One pure tone that dies away: down to a third after `tau` seconds. */
export function ping(y: Wave, f: number, a: number, tau: number, phase = 0, attack = 0.0008, at = 0): Wave {
  if (f > SR * 0.47) return y;
  const w = (TAU * f) / SR;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const e = Math.exp(-1 / (tau * SR));
  let re = Math.cos(phase) * a;
  let im = Math.sin(phase) * a;
  let up = 0;
  const ka = 1 - Math.exp(-1 / (attack * SR));
  const from = Math.max(0, Math.round(at * SR));
  const until = Math.min(y.length, from + Math.round(tau * SR * 7.5));
  for (let i = from; i < until; i++) {
    up += (1 - up) * ka;
    y[i]! += im * up;
    const next = (re * c - im * s) * e;
    im = (re * s + im * c) * e;
    re = next;
  }
  return y;
}

/** How loud something seems: see `loudness`. */
const QUIETEST = -120;

/**
 * Loudness in decibels below the loudest a speaker can go: the loudest 60 ms, weighted like the ear (the K curve of
 * ITU-R BS.1770), which hardly notices deep notes and is keen on the ones that carry speech.
 */
export function loudness(x: Float32Array, rate = SR): number {
  // A shelf of 4 dB above 1.5 kHz
  const w = (TAU * 1500) / rate;
  const cos = Math.cos(w);
  const A = 10 ** (4 / 40);
  const root = (2 * Math.sqrt(A) * Math.sin(w)) / 1.4;
  const a0 = A + 1 - (A - 1) * cos + root;
  const b = [(A * (A + 1 + (A - 1) * cos + root)) / a0, (-2 * A * (A - 1 + (A + 1) * cos)) / a0, (A * (A + 1 + (A - 1) * cos - root)) / a0] as const;
  const a = [(2 * (A - 1 - (A + 1) * cos)) / a0, (A + 1 - (A - 1) * cos - root) / a0] as const;
  // and nothing below 38 Hz
  const v = (TAU * 38) / rate;
  const vc = Math.cos(v);
  const al = Math.sin(v);
  const h0 = 1 + al;
  const h = [(1 + vc) / 2 / h0, -(1 + vc) / h0, (-2 * vc) / h0, (1 - al) / h0] as const;
  const window = Math.max(1, Math.round(rate * 0.06));
  const past = new Float32Array(window);
  let s1 = 0;
  let s2 = 0;
  let t1 = 0;
  let t2 = 0;
  let sum = 0;
  let most = 0;
  for (let i = 0; i < x.length; i++) {
    const u = x[i]!;
    const m = b[0] * u + s1;
    s1 = b[1] * u - a[0] * m + s2;
    s2 = b[2] * u - a[1] * m;
    const y = h[0] * m + t1;
    t1 = h[1] * m - h[2] * y + t2;
    t2 = h[0] * m - h[3] * y;
    const e = y * y;
    sum += e - past[i % window]!;
    past[i % window] = e;
    if (sum > most) most = sum;
  }
  return most <= 0 ? QUIETEST : Math.max(QUIETEST, 10 * Math.log10(most / window));
}

/** Makes it seem `db` loud, without letting it clip. */
export function seem(x: Wave, db: number): Wave {
  const g = Math.min(0.97 / peakOf(x), 10 ** ((db - loudness(x)) / 20));
  for (let i = 0; i < x.length; i++) x[i]! *= g;
  return x;
}

/** Joins the end of a sound to its beginning over `s` seconds, so that it can go round without a seam. */
export function loopEnds(x: Wave, s: number): Wave {
  const n = Math.min(Math.round(s * SR), x.length >> 1);
  const out = x.slice(0, x.length - n);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    out[i] = x[i]! * Math.sqrt(k) + x[out.length + i]! * Math.sqrt(1 - k);
  }
  return out;
}

// ---------- Materials ----------

/** [times the lowest note, how strong, how long it rings compared to the lowest] */
export type Material = readonly (readonly [number, number, number])[];

export const GLASS: Material = [[1, 1, 1], [2.32, 0.8, 0.7], [4.25, 0.55, 0.45], [6.63, 0.35, 0.28], [9.38, 0.2, 0.2]];
export const STEEL: Material = [[1, 1, 1], [2.74, 0.75, 0.75], [5.4, 0.5, 0.5], [8.93, 0.3, 0.32]];
export const WOOD: Material = [[1, 1, 1], [2.57, 0.6, 0.6], [4.95, 0.35, 0.4], [8.1, 0.18, 0.28]];
export const PLASTIC: Material = [[1, 1, 1], [1.87, 0.8, 0.8], [3.1, 0.55, 0.6], [4.75, 0.35, 0.45]];
export const COIN: Material = [[1, 0.5, 1], [1.66, 1, 0.8], [2.57, 0.7, 0.55], [3.52, 0.4, 0.4]];
/** Hum, prime, a minor third, fifth, nominal, and what is above them. */
export const BELL: Material = [[0.5, 0.55, 1.7], [1, 0.7, 1], [1.183, 0.65, 0.75], [1.506, 0.3, 0.6], [2, 0.9, 0.55], [2.51, 0.25, 0.38], [2.66, 0.25, 0.35], [3.01, 0.35, 0.3], [4.17, 0.28, 0.2], [5.43, 0.2, 0.14], [6.8, 0.12, 0.1]];

/** Strikes something: every part of it rings at its own pitch, and never twice quite the same way. */
export function strike(y: Wave, what: Material, f: number, a: number, tau: number, r: Dice, at = 0): Wave {
  for (const [times, strength, lasts] of what) ping(y, f * times * (1 + 0.012 * r()), a * strength * (1 + 0.3 * r()), tau * lasts, r() * 3, 0.0005, at);
  return y;
}

/** The click of two hard things touching, before anything has had time to ring. */
export function contact(y: Wave, a: number, r: Dice, at = 0, bright = 3000, length = 0.0025): Wave {
  const x = noise(length * 6, r);
  shape(x, (t) => Math.exp(-t / length));
  return add(y, filt(filt(x, "bp", bright, 0.6), "lp", 9000), a, at);
}

/** Something heavy meets the ground: a low knock that sags a little, and the dull noise of the meeting. */
export function thump(y: Wave, f: number, a: number, tau: number, r: Dice, at = 0): Wave {
  const x = secs(tau * 7);
  let phase = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    phase += (TAU * f * (1 + 0.55 * Math.exp(-t / 0.014))) / SR;
    x[i] = Math.sin(phase) * (1 - Math.exp(-t / 0.0015)) * Math.exp(-t / tau);
  }
  const dull = pink(tau * 4, r);
  shape(dull, (t) => Math.exp(-t / (tau * 0.5)));
  add(x, filt(filt(dull, "lp", f * 7), "hp", f * 0.8), 1.1);
  return add(y, x, a, at);
}

/** Air moving past: louder and brighter in the middle. `peak` (0 to 1) is when it passes. */
export function whoosh(s: number, low: number, high: number, r: Dice, peak = 0.45, q = 1.1): Wave {
  const x = pink(s, r);
  const bell = (t: number): number => {
    const k = t / s;
    return k < peak ? Math.sin((k / peak) * Math.PI * 0.5) ** 2 : Math.cos(((k - peak) / (1 - peak)) * Math.PI * 0.5) ** 2;
  };
  glide(x, "bp", (t) => low + (high - low) * bell(t), q);
  return shape(x, (t) => bell(t) ** 1.4);
}

/** Cloth against cloth. */
export function cloth(s: number, r: Dice, bright = 1700): Wave {
  const x = pink(s, r);
  filt(filt(x, "bp", bright, 0.5), "hp", 350);
  let wave = 0;
  for (let i = 0; i < x.length; i++) {
    wave += (r() - wave) * 0.0016;
    const k = i / x.length;
    x[i]! *= (0.35 + 6 * Math.abs(wave)) * Math.sin(Math.PI * k ** 0.6);
  }
  return x;
}

/** Many tiny things in a row: paper, gravel, splinters, sparks. `make` paints one at a time; `density(k)` is how many a second. */
export function scatter(y: Wave, from: number, to: number, density: (k: number) => number, r: Dice, make: (at: number, k: number) => void): Wave {
  for (let t = from; t < to; ) {
    const k = (t - from) / (to - from);
    t += -Math.log(1 - Math.min(0.999, (r() + 1) / 2)) / Math.max(0.5, density(k));
    if (t < to) make(t, k);
  }
  return y;
}

/** Paper being handled: creases, each a snap of its own. */
export function paper(s: number, r: Dice, density = 90, bright = 3600): Wave {
  const y = secs(s);
  scatter(y, 0, s * 0.94, (k) => density * (0.3 + 1.4 * Math.sin(Math.PI * k)), r, (at) => {
    const x = noise(0.012, r);
    const tau = between(r, 0.0008, 0.0034);
    shape(x, (t) => Math.exp(-t / tau));
    add(y, filt(x, "bp", bright * between(r, 0.5, 1.6), 1.1), 0.15 + 0.85 * Math.abs(r()) ** 3, at);
  });
  const rub = filt(filt(noise(s, r), "bp", bright, 0.7), "lp", 7500);
  add(y, shape(rub, (t) => Math.sin((Math.PI * t) / s) ** 2), 0.09);
  return filt(y, "hp", 500);
}

/** Splinters of glass falling and settling. */
export function shards(s: number, r: Dice, density = 70, small = 1): Wave {
  const y = secs(s + 0.12);
  scatter(y, 0, s, (k) => density * (1 - k) ** 1.6, r, (at, k) => {
    const f = between(r, 1700, 5200) * small;
    strike(y, GLASS, f, (0.1 + 0.6 * Math.abs(r()) ** 2) * (1 - 0.7 * k), between(r, 0.012, 0.05), r, at);
  });
  return y;
}

/** Steps up to a mouth: how it is open, in Hz. */
const VOWELS = { a: [720, 1150, 2500], o: [520, 860, 2400], u: [330, 760, 2300], e: [500, 1750, 2500], i: [300, 2150, 2900], ă: [540, 1300, 2450] } as const;
export type Vowel = keyof typeof VOWELS;

/** A person out of breath: more air than voice, the way people really sound when they hit the ground. */
export function gasp(s: number, vowel: Vowel, f: number, r: Dice, voiced = 0.5, size = 1): Wave {
  const x = secs(s);
  const env = (t: number): number => (1 - Math.exp(-t / 0.018)) * Math.exp(-Math.max(0, t - s * 0.3) / (s * 0.2));
  // The cords: a soft pulse, never quite even, sinking as the air runs out
  let phase = 0;
  let wander = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    wander += (r() - wander) * 0.002;
    phase += (f * (1.08 - 0.32 * (t / s)) * (1 + 1.4 * wander)) / SR;
    const p = phase % 1;
    x[i] = (p < 0.62 ? Math.sin((Math.PI * p) / 0.62) ** 2 - 0.32 : -0.32) * voiced;
  }
  const air = pink(s, r);
  add(x, air, 0.5 + 0.5 * (1 - voiced));
  const y = secs(s);
  VOWELS[vowel].forEach((v, i) => add(y, filt(filt(x.slice() as Wave, "bp", v * size, 4.5 + i), "lp", 5000), [1, 0.55, 0.22][i]!));
  add(y, filt(x, "lp", 420), 0.25);
  return shape(y, env);
}

/**
 * Puts a sound somewhere: a few walls close by, then a tail that smears and darkens (eight combs and four all-passes, after
 * Schroeder and Moorer). Things that happen in the same place share the same air. `tail` is how long it takes to fade by 60 dB.
 */
export function street(x: Wave, r: Dice, wet = 0.16, tail = 0.35): Wave {
  const y = new Float32Array(x.length + Math.round(tail * 0.8 * SR)) as Wave;
  y.set(x);
  const heard = filt(filt(x.slice() as Wave, "lp", 4200), "hp", 170);
  for (let k = 0; k < 6; k++) add(y, heard, wet * (0.75 - 0.1 * k) * (k % 2 ? -1 : 1), 0.0085 + 0.0068 * k + 0.0016 * Math.abs(r()));

  const late = new Float32Array(y.length) as Wave;
  for (const ms of [25.3, 26.9, 28.9, 30.7, 32.2, 33.8, 35.3, 36.7]) {
    const n = Math.round((ms / 1000) * SR);
    const line = new Float32Array(n);
    const back = 10 ** ((-3 * ms) / 1000 / tail);
    let dull = 0;
    for (let i = 0, k = 0; i < late.length; i++) {
      const out = line[k]!;
      dull += (out - dull) * 0.62;
      line[k] = (heard[i] ?? 0) + dull * back;
      late[i]! += out;
      k = k + 1 === n ? 0 : k + 1;
    }
  }
  for (const ms of [12.6, 10, 7.7, 5.1]) {
    const n = Math.round((ms / 1000) * SR);
    const line = new Float32Array(n);
    for (let i = 0, k = 0; i < late.length; i++) {
      const out = line[k]!;
      const v = late[i]!;
      line[k] = v + out * 0.5;
      late[i] = out - v;
      k = k + 1 === n ? 0 : k + 1;
    }
  }
  return fadeEnd(add(y, late, wet * 0.17, 0.012), tail * 0.35);
}
