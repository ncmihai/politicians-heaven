import type { SoundName } from "../../game/types";
import {
  add, BELL, between, clamp, cloth, COIN, contact, drive, fadeEnd, filt, gasp, GLASS, glide, level, loopEnds, noise, paper, peakOf, ping, pink, PLASTIC, rng, scatter, secs,
  seem, shape, shards, SR, STEEL, street, strike, thump, whoosh, WOOD, type Dice, type Vowel, type Wave,
} from "./dsp";
import { bari, bass, brass, brush, kick, rhodes, ride, saw, snare, speak, trumpet, vibes } from "./instruments";

// Every sound of the game, as something that could be recorded: leather, glass, steel, paper, a body on the asphalt. What the
// game has to say in notes (a level, a victory, bad news) is played by the band, in the key of the music. No beeps.
// What the simulation asks for is in SoundName; the rest comes from what is on the screen (see soundscape.ts).

/** Sounds the simulation knows nothing about. */
export type LocalSound =
  | "stepStone"
  | "stepGrass"
  | "stepWater"
  | "grunt"
  | "heartbeat"
  | "land"
  | "slam"
  | "askReporter"
  | "aimPaparazzi"
  | "askAnchor"
  | "aimCameraman"
  | "aimEditor"
  | "askCocalar"
  | "askTroll"
  | "askVoter"
  | "wind"
  | "fallReporter"
  | "fallPaparazzi"
  | "fallAnchor"
  | "fallCameraman"
  | "fallEditor"
  | "fallCocalar"
  | "fallHandcuff"
  | "fallTroll"
  | "fallBot"
  | "fallMasked"
  | "fallCrowd";

export type SoundId = SoundName | LocalSound;

export interface Recipe {
  /** How loud it seems, in decibels (see `loudness`): what you must hear on top, what never stops at the bottom. */
  level: number;
  /** The same thing done several times over, never quite the same way. */
  takes?: number;
  /** Nothing is heard from further away than this. */
  range?: number;
  /** Calls within this many milliseconds become one sound, a little louder. */
  gather?: number;
  /** Always heard, however much is going on: it tells you something you have to know. */
  must?: boolean;
  /** How much of the street comes back with it. */
  wet?: number;
  /** It has notes in it: it stays in the key of the music, and is always played at the same pitch. */
  tuned?: boolean;
  /** The music steps back while it lasts. */
  solo?: boolean;
  make: (r: Dice) => Wave;
}

const FIGHT = 38;
const FAR = 90;

const mix = (s: number, paint: (y: Wave) => void): Wave => {
  const y = secs(s);
  paint(y);
  return y;
};
const dying = (x: Wave, tau: number): Wave => shape(x, (t) => Math.exp(-t / tau));

// ---------- Things that happen in more than one sound ----------

/** Somebody goes down: the knees, then the rest, and the coat. */
function bodyFalls(y: Wave, r: Dice, at: number, weight = 1): void {
  thump(y, 84 / weight, 0.75 * weight, 0.034 * weight, r, at);
  thump(y, 62 / weight, 0.9 * weight, 0.05 * weight, r, at + between(r, 0.05, 0.075));
  add(y, cloth(0.26, r, 1300), 0.8, at);
  contact(y, 0.25, r, at + 0.004, 800, 0.005);
}

/** Heard through a loudspeaker on a pole. */
const overSpeaker = (x: Wave): Wave => filt(drive(level(filt(filt(filt(x, "hp", 380), "lp", 3200), "pk", 1700, 1.2, 6), 1), 2.2), "lp", 4200);

/** The microphone hears itself, for a moment. */
const feedback = (y: Wave, f: number, a: number, at: number): Wave => ping(ping(y, f, a, 0.07, 0, 0.05, at), f * 2.002, a * 0.25, 0.04, 0, 0.06, at);

/** A motor the size of a thumb: gears that never quite mesh, more rattle than note. */
function servo(s: number, from: number, to: number, r: Dice): Wave {
  const y = secs(s);
  let p = 0;
  let wander = 0;
  let tooth = 1;
  let last = 0;
  for (let i = 0; i < y.length; i++) {
    const k = i / y.length;
    wander += (r() - wander) * 0.004;
    p += ((from + (to - from) * k) * (1 + 1.6 * wander)) / SR;
    if (Math.floor(p) !== last) {
      last = Math.floor(p);
      tooth = 0.6 + 0.4 * r();
    }
    const q = p % 1;
    y[i] = tooth * Math.exp(-q * 6) * r() + 0.3 * ((q < 0.5 ? q : 1 - q) * 2 - 0.5);
  }
  filt(filt(y, "bp", 1700, 0.6), "lp", 4200);
  return shape(y, (t) => Math.min(1, t / 0.02, (s - t) / 0.04));
}

function explosion(r: Dice, s: number, low: number): Wave {
  const y = secs(s);
  const body = pink(s, r);
  glide(body, "lp", (t) => 85 + 4600 * Math.exp(-t / 0.04) + 800 * Math.exp(-t / 0.22), 0.8);
  add(y, shape(body, (t) => (1 - Math.exp(-t / 0.0012)) * (Math.exp(-t / 0.085) + 0.32 * Math.exp(-t / (s * 0.3)))), 1.5);
  thump(y, low, 1, s * 0.13, r);
  contact(y, 0.8, r, 0, 1500, 0.006);
  // What was thrown up comes down
  scatter(y, 0.14, s * 0.8, (k) => 42 * (1 - k), r, (at, k) => add(y, filt(dying(noise(0.024, r), between(r, 0.002, 0.007)), "bp", between(r, 450, 2300), 1.3), 0.3 * (1 - k), at));
  drive(level(y, 0.95), 1.8);
  return fadeEnd(filt(filt(y, "hp", 34), "lp", 7600), s * 0.35);
}

/** A bodywork's worth of steel folding. */
function wreck(r: Dice, s: number): Wave {
  const y = secs(s);
  for (let k = 0; k < 44; k++) {
    const f = 165 * 34 ** ((k + 0.5 + 0.5 * r()) / 44);
    ping(y, f, (0.35 + 0.65 * Math.abs(r())) / (1 + f / 1900), between(r, 0.05, 0.24) * (f < 900 ? 1.5 : 0.8), r() * 3, 0.0008);
  }
  level(y, 0.7);
  let rough = 0;
  const crunch = noise(0.4, r);
  for (let i = 0; i < crunch.length; i++) {
    if (i % 90 === 0) rough = Math.abs(r());
    crunch[i]! *= rough * Math.exp(-i / SR / 0.075);
  }
  add(y, filt(filt(crunch, "bp", 1200, 0.5), "hp", 240), 1.7);
  thump(y, 52, 1.2, 0.09, r);
  add(y, shards(0.55, r, 90), 0.3, 0.05);
  return filt(drive(level(y, 0.95), 1.7), "lp", 8200);
}

/** Six cylinders, too much throttle. `revs(t)` is how many strokes a second. */
function engine(r: Dice, s: number, revs: (t: number) => number): Wave {
  const y = secs(s);
  let p = 0;
  let last = 0;
  let kickOf = 1;
  for (let i = 0; i < y.length; i++) {
    const t = i / SR;
    p += revs(t) / SR;
    if (Math.floor(p) !== last) {
      last = Math.floor(p);
      // No two strokes are alike
      kickOf = 1 + 0.35 * r();
    }
    const q = p % 1;
    y[i] = kickOf * Math.exp(-q * 5.5) * Math.sin(q * 22) + 0.16 * r() * Math.exp(-q * 3);
  }
  filt(y, "pk", 115, 1.4, 9);
  filt(y, "pk", 260, 1.6, 6);
  filt(y, "pk", 720, 1.4, 4);
  filt(y, "hp", 45);
  filt(y, "lp", 2900);
  return drive(level(y, 0.95), 2.3);
}

/** Keys of a laptop, by somebody who does nothing else all day. */
function keys(y: Wave, r: Dice, from: number, count: number): void {
  let at = from;
  for (let i = 0; i < count; i++) {
    contact(y, between(r, 0.3, 0.6), r, at, between(r, 2300, 3300), 0.0016);
    strike(y, PLASTIC, between(r, 620, 860), between(r, 0.2, 0.42), 0.006, r, at);
    at += between(r, 0.045, 0.12);
  }
}

/** A telephone buzzing on a table, twice. */
function buzz(y: Wave, r: Dice, at: number, a: number): void {
  for (const start of [0, 0.19]) {
    const s = 0.13;
    const x = secs(s);
    let p = 0;
    for (let i = 0; i < x.length; i++) {
      p += (168 + 5 * r()) / SR;
      x[i] = Math.sin(p * Math.PI * 2) + 0.5 * Math.sin(p * Math.PI * 6) + 0.25 * r() * Math.sin(p * Math.PI * 2);
    }
    add(y, filt(shape(x, (t) => Math.min(1, t / 0.01, (s - t) / 0.02)), "pk", 520, 2, 6), a, at + start);
  }
}

/** A bear, or something with lungs like that. */
function roar(r: Dice, s: number): Wave {
  const x = secs(s);
  let p = 0;
  let f = 68;
  let strength = 1;
  let n = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    p += f / SR;
    if (p >= 1) {
      p -= 1;
      n++;
      f = (74 - 26 * (t / s)) * (1 + 0.24 * r());
      strength = (n % 2 ? 1 : 0.55) * (1 + 0.4 * r());
    }
    x[i] = strength * Math.exp(-p * 4.2) * (1 - 2 * p) + 0.32 * r() * (0.4 + 0.6 * Math.exp(-p * 3));
  }
  const y = secs(s);
  // The mouth opens, and closes again
  const jaw = (t: number): number => Math.sin(Math.PI * clamp(t / s, 0, 1) ** 0.7) ** 1.2;
  for (const [shut, open, q, g] of [[260, 560, 3, 1], [620, 1150, 4, 0.8], [1500, 2300, 4, 0.4]] as const) add(y, glide(x.slice() as Wave, "bp", (t) => shut + (open - shut) * jaw(t), q), g);
  add(y, filt(x, "lp", 210), 0.5);
  shape(y, (t) => (1 - Math.exp(-t / 0.05)) * Math.exp(-Math.max(0, t - s * 0.4) / (s * 0.17)));
  return filt(drive(level(y, 0.95), 2.4), "lp", 4200);
}

/** Water, or cabbage: small bubbles that rise as they close. */
function wet(y: Wave, r: Dice, from: number, to: number, count: number, a = 0.6): void {
  for (let k = 0; k < count; k++) {
    const s = between(r, 0.035, 0.08);
    const f = between(r, 240, 620);
    const x = pink(s, r);
    glide(x, "bp", (t) => f * (1 + 2.1 * (t / s)), 5);
    add(y, shape(x, (t) => Math.sin((Math.PI * t) / s) ** 2), a * between(r, 0.4, 1), between(r, from, to));
  }
}

/** A chain, a bunch of keys, a pair of handcuffs. */
function chain(y: Wave, r: Dice, from: number, to: number, perSecond: number, f: number, a: number): void {
  scatter(y, from, to, () => perSecond, r, (at) => strike(y, STEEL, f * between(r, 0.8, 1.35), a * between(r, 0.3, 1), 0.011, r, at));
}

/** Notes struck one after the other: [note, seconds, how hard]. */
function notes(y: Wave, play: (m: number, v: number) => Wave, list: readonly (readonly [number, number, number])[], gain = 1): void {
  for (const [m, at, v] of list) add(y, play(m, v), gain * v, at);
}

const vowel = (r: Dice, from: readonly Vowel[]): Vowel => from[Math.floor(Math.abs(r()) * from.length * 0.999)]!;

export const RECIPES: Record<SoundId, Recipe> = {
  // ---------- What the candidates throw, and how it lands ----------
  throwMuzzle: {
    level: -35, takes: 4, range: 24, wet: 0.08,
    make: (r) => mix(0.24, (y) => {
      add(y, whoosh(0.18, 300, 1250, r, 0.5));
      add(y, cloth(0.14, r), 0.5);
      strike(y, STEEL, between(r, 2300, 2900), 0.03, 0.02, r, 0.05);
    }),
  },
  throwPhone: {
    level: -35, takes: 4, range: 24, wet: 0.08,
    make: (r) => mix(0.24, (y) => {
      add(y, whoosh(0.18, 280, 1100, r, 0.5));
      add(y, cloth(0.14, r), 0.5);
      strike(y, PLASTIC, between(r, 1100, 1400), 0.04, 0.006, r, 0.04);
    }),
  },
  throwGlass: {
    level: -34, takes: 4, range: 24, wet: 0.08,
    make: (r) => mix(0.3, (y) => {
      add(y, whoosh(0.18, 320, 1300, r, 0.5));
      // Ice, against the side of the glass
      strike(y, GLASS, between(r, 2500, 2900), 0.05, 0.03, r, 0.035);
      strike(y, GLASS, between(r, 3000, 3500), 0.035, 0.025, r, 0.085);
    }),
  },
  throwCross: {
    level: -35, takes: 4, range: 24, wet: 0.08,
    make: (r) => mix(0.3, (y) => {
      add(y, whoosh(0.18, 320, 1400, r, 0.5));
      strike(y, STEEL, between(r, 1750, 2050), 0.035, 0.06, r, 0.03);
    }),
  },
  hitMuzzle: {
    level: -31, takes: 5, range: 30, gather: 85,
    make: (r) => mix(0.16, (y) => {
      // Leather on a coat
      add(y, filt(dying(noise(0.05, r), between(r, 0.006, 0.01)), "bp", between(r, 1000, 1400), 0.5), 1);
      thump(y, between(r, 108, 130), 0.8, 0.024, r);
      strike(y, STEEL, between(r, 2500, 3100), 0.05, 0.008, r, 0.008);
    }),
  },
  hitPhone: {
    level: -31, takes: 5, range: 30, gather: 85,
    make: (r) => mix(0.17, (y) => {
      contact(y, 0.5, r, 0, 2300);
      strike(y, PLASTIC, between(r, 420, 540), 0.55, 0.013, r);
      thump(y, between(r, 140, 165), 0.6, 0.02, r);
      // The battery cover
      strike(y, PLASTIC, between(r, 1500, 2100), 0.06, 0.004, r, between(r, 0.045, 0.06));
    }),
  },
  hitGlass: {
    level: -31, takes: 5, range: 30, gather: 95,
    make: (r) => mix(0.34, (y) => {
      contact(y, 0.7, r, 0, 4800);
      strike(y, GLASS, between(r, 1700, 2300), 0.3, 0.03, r);
      add(y, shards(0.18, r, 95, 1.1), 0.42, 0.008);
      thump(y, 150, 0.35, 0.018, r);
    }),
  },
  hitCross: {
    level: -32, takes: 5, range: 30, gather: 95,
    make: (r) => mix(0.26, (y) => {
      contact(y, 0.4, r, 0, 2400);
      strike(y, STEEL, between(r, 980, 1240), 0.2, 0.045, r);
      thump(y, between(r, 125, 145), 0.6, 0.022, r);
    }),
  },
  hit: {
    level: -33, takes: 5, range: 28, gather: 95,
    make: (r) => mix(0.13, (y) => {
      add(y, filt(dying(noise(0.045, r), 0.007), "bp", between(r, 1400, 2000), 0.6), 0.9);
      thump(y, 150, 0.45, 0.018, r);
    }),
  },
  case: {
    level: -31, takes: 4, range: 28, gather: 110,
    make: (r) => mix(0.24, (y) => {
      thump(y, between(r, 90, 104), 0.9, 0.034, r);
      add(y, cloth(0.08, r, 900), 0.4);
      contact(y, 0.25, r, 0.03, 3200);
      strike(y, STEEL, 2700, 0.06, 0.008, r, 0.032);
    }),
  },

  // ---------- The other weapons ----------
  atm: {
    level: -32, takes: 3, range: FIGHT, gather: 90,
    make: (r) => mix(0.42, (y) => {
      // The machine counts your notes, then lets the coins go
      for (let i = 0; i < 9; i++) add(y, filt(dying(noise(0.012, r), 0.0022), "bp", 2500, 0.8), 0.5, i * 0.021);
      contact(y, 0.5, r, 0.19, 1500, 0.004);
      for (let i = 0; i < 4; i++) strike(y, COIN, between(r, 2900, 3500), 0.12, 0.035, r, 0.2 + i * 0.03 + 0.012 * r());
    }),
  },
  flutter: {
    level: -35, takes: 3, range: FIGHT, gather: 90,
    make: (r) => mix(0.55, (y) => {
      for (let i = 0; i < 15; i++) add(y, filt(shape(pink(0.036, r), (t) => Math.sin((Math.PI * t) / 0.036) ** 2), "bp", between(r, 800, 1700), 0.7), 0.5 + 0.4 * Math.sin(i * 0.6), i * 0.032);
    }),
  },
  envelope: {
    level: -31, takes: 3, range: FIGHT, gather: 90,
    make: (r) => mix(0.4, (y) => {
      add(y, whoosh(0.3, 220, 1150, r, 0.4), 1.1);
      add(y, paper(0.2, r, 70, 2600), 0.8);
    }),
  },
  papers: {
    level: -31, takes: 3, range: FIGHT, gather: 90,
    make: (r) => mix(0.42, (y) => {
      add(y, paper(0.34, r, 190, 3300));
      add(y, whoosh(0.28, 300, 1500, r, 0.35), 0.8);
    }),
  },
  mic: {
    level: -28, takes: 4, range: FIGHT, gather: 120,
    make: (r) => mix(0.5, (y) => {
      // The sky, through a bad cable
      scatter(y, 0, 0.17, (k) => 420 * (1 - k), r, (at) => contact(y, between(r, 0.15, 0.7), r, at, between(r, 1500, 5200), 0.0011));
      thump(y, 66, 0.8, 0.05, r);
      const rumble = pink(0.4, r);
      add(y, shape(filt(rumble, "lp", 420), (t) => Math.exp(-t / 0.09)), 0.9);
      feedback(y, between(r, 1900, 2300), 0.035, 0.06);
    }),
  },
  lob: {
    level: -31, takes: 3, range: FIGHT, gather: 90,
    make: (r) => mix(0.3, (y) => {
      // Out of a tube
      const x = dying(pink(0.12, r), 0.028);
      add(y, filt(x.slice() as Wave, "bp", 165, 3), 1.2);
      add(y, filt(x, "bp", 330, 3), 0.7);
      thump(y, 92, 0.6, 0.03, r);
      add(y, whoosh(0.22, 250, 900, r, 0.3), 0.35, 0.03);
    }),
  },
  splat: {
    level: -24, takes: 4, range: FIGHT, gather: 90,
    make: (r) => mix(0.55, (y) => {
      // Cabbage rolls, at speed
      thump(y, 74, 1, 0.055, r);
      add(y, filt(dying(pink(0.2, r), 0.035), "lp", 1500), 0.9);
      wet(y, r, 0.01, 0.12, 7, 0.9);
      wet(y, r, 0.12, 0.42, 5, 0.35);
    }),
  },
  blast: {
    level: -22, takes: 4, range: 60, gather: 90, wet: 0.24,
    make: (r) => explosion(r, 1, 56),
  },
  glass: {
    level: -20, takes: 3, range: 60, wet: 0.2,
    make: (r) => mix(1.1, (y) => {
      contact(y, 0.9, r, 0, 4200, 0.004);
      thump(y, 96, 0.55, 0.04, r);
      strike(y, GLASS, between(r, 950, 1150), 0.35, 0.07, r);
      add(y, shards(0.75, r, 150, 0.9), 0.6);
      add(y, shape(glide(pink(0.4, r), "bp", (t) => 1500 - 2400 * t, 1), (t) => Math.exp(-t / 0.11)), 0.6, 0.03);
    }),
  },

  // ---------- Specials (voices from public/sounds take their place when there are any) ----------
  shout: {
    level: -14, range: FAR, must: true, solo: true,
    make: (r) => level(drive(gasp(1.2, "a", 340, r, 1, 1.12), 2.5), 0.9),
  },
  vadim: {
    level: -14, range: FAR, must: true, solo: true,
    make: (r) => mix(1.2, (y) => {
      for (const [v, f, at] of [["e", 185, 0], ["i", 195, 0.17], ["a", 205, 0.33], ["e", 220, 0.5], ["e", 170, 0.68]] as const) add(y, gasp(at > 0.6 ? 0.5 : 0.2, v, f, r, 1), 1, at);
      drive(level(y, 0.9), 1.8);
    }),
  },
  basescu: {
    level: -19, range: FAR, must: true, tuned: true, solo: true,
    make: (r) => mix(2, (y) => {
      // Two cubes, a glass set down on the bar, and the piano player looks up
      strike(y, GLASS, 2650, 0.4, 0.07, r, 0);
      strike(y, GLASS, 3120, 0.34, 0.06, r, 0.17);
      add(y, shape(glide(pink(0.4, r), "bp", (t) => 520 + 380 * Math.sin(t * 26), 2), (t) => Math.sin((Math.PI * t) / 0.4)), 0.5, 0.08);
      thump(y, 132, 0.5, 0.03, r, 0.44);
      strike(y, GLASS, 1420, 0.3, 0.11, r, 0.44);
      notes(y, (m, v) => rhodes(m, v, 1.5), [[51, 0.44, 0.5], [58, 0.455, 0.5], [62, 0.47, 0.5], [67, 0.485, 0.55]], 0.55);
      add(y, bass(36, 0.7, 1.4), 0.4, 0.44);
      add(y, brush(0.6), 0.25, 0.44);
    }),
  },
  becali: {
    level: -18, range: FAR, must: true, wet: 0.3, tuned: true, solo: true,
    make: (r) => mix(3, (y) => {
      // A church bell, and the choir that goes with it
      contact(y, 0.35, r, 0, 1400, 0.006);
      strike(y, BELL, 262, 0.5, 0.85, r);
      const choir = secs(2.6);
      for (const [f, a] of [[131, 0.5], [196, 0.5], [262, 0.45], [330, 0.4]] as const) for (const d of [0.996, 1.004]) saw(choir, f * d, a, r);
      filt(filt(choir, "lp", 760), "pk", 520, 1.4, 6);
      add(y, shape(level(choir, 1), (t) => Math.min(1, t / 0.35) * Math.exp(-Math.max(0, t - 0.7) / 0.6)), 0.3);
    }),
  },

  // ---------- The players ----------
  hurt: {
    level: -19, takes: 4, range: FIGHT, must: true,
    make: (r) => mix(0.34, (y) => {
      thump(y, between(r, 76, 86), 1, 0.048, r);
      thump(y, 128, 0.45, 0.018, r, 0.012);
      contact(y, 0.4, r, 0, 900, 0.005);
      add(y, cloth(0.2, r, 1400), 0.8, 0.01);
    }),
  },
  grunt: {
    level: -27, takes: 5, range: 30,
    make: (r) => gasp(between(r, 0.2, 0.28), vowel(r, ["ă", "a", "u"]), between(r, 135, 160), r, 0.5),
  },
  dodge: {
    level: -29, takes: 4, range: 26,
    make: (r) => mix(0.55, (y) => {
      add(y, cloth(0.32, r), 1);
      add(y, whoosh(0.27, 170, 820, r, 0.45), 0.9);
      thump(y, 92, 0.5, 0.026, r, 0.15);
      thump(y, 74, 0.6, 0.034, r, 0.29);
      add(y, cloth(0.2, r, 1100), 0.6, 0.27);
    }),
  },
  land: {
    level: -21, takes: 2, range: FIGHT, must: true,
    make: (r) => mix(0.5, (y) => bodyFalls(y, r, 0, 1.25)),
  },
  heal: {
    level: -30, range: 30, gather: 260, tuned: true,
    make: () => mix(1.6, (y) => {
      notes(y, (m, v) => rhodes(m, v, 1.5), [[63, 0, 0.34], [67, 0.05, 0.36], [70, 0.1, 0.38], [74, 0.15, 0.42]], 1);
    }),
  },
  saved: {
    level: -18, range: FAR, must: true, wet: 0.25, tuned: true,
    make: (r) => mix(2.4, (y) => {
      add(y, kick(0.9, true), 0.8);
      add(y, brass([51, 58, 62, 67, 70], 1.1, 0.75, { fall: false }), 0.6);
      add(y, ride(0.8, true, 1.9), 0.4);
      strike(y, BELL, 311, 0.16, 0.7, r);
      add(y, bass(39, 0.9, 2), 0.5);
    }),
  },
  coin: {
    level: -39, takes: 5, range: 22, gather: 80,
    make: (r) => mix(0.2, (y) => {
      const f = between(r, 2950, 3400);
      contact(y, 0.2, r, 0, 5200);
      strike(y, COIN, f, 0.3, 0.03, r);
      strike(y, COIN, f * 1.02, 0.2, 0.026, r, between(r, 0.04, 0.06));
    }),
  },
  cash: {
    level: -25, takes: 2, range: 30,
    make: (r) => mix(0.7, (y) => {
      // Counted under the table, then a pat on the envelope
      for (let i = 0; i < 6; i++) add(y, paper(0.075, r, 150, 2700), 0.9, i * 0.068);
      thump(y, 118, 0.6, 0.03, r, 0.47);
      add(y, filt(dying(noise(0.05, r), 0.008), "bp", 1500, 0.6), 0.5, 0.47);
    }),
  },
  powerup: {
    level: -23, range: FAR, tuned: true,
    make: () => mix(1.7, (y) => {
      notes(y, (m, v) => vibes(m, v, 1.6), [[67, 0, 0.55], [70, 0.075, 0.6], [75, 0.15, 0.7]], 1);
      add(y, bass(39, 0.75, 1.1), 0.55);
      add(y, brush(0.7), 0.5);
      add(y, brush(0.8), 0.6, 0.15);
      add(y, ride(0.5, false, 1.3), 0.25, 0.15);
    }),
  },
  unlock: {
    level: -19, range: FAR, must: true, tuned: true,
    make: () => mix(2, (y) => {
      add(y, brass([51, 58, 62, 67], 0.11, 0.8), 0.7);
      add(y, brass([53, 60, 63, 68], 0.11, 0.8), 0.7, 0.17);
      add(y, brass([55, 57, 62, 65, 71], 0.11, 0.85), 0.7, 0.34);
      add(y, brass([51, 57, 62, 67, 72], 0.75, 0.85), 0.8, 0.51);
      add(y, kick(0.8), 0.6);
      add(y, kick(0.9, true), 0.7, 0.51);
      add(y, ride(0.8, true, 1.4), 0.45, 0.51);
      add(y, bass(36, 0.9, 1.4), 0.7, 0.51);
    }),
  },
  stamp: {
    level: -21, takes: 3, range: FAR,
    make: (r) => mix(0.3, (y) => {
      contact(y, 0.2, r, 0, 2300);
      thump(y, between(r, 88, 98), 1, 0.036, r, 0.014);
      strike(y, WOOD, 300, 0.4, 0.016, r, 0.014);
      add(y, filt(dying(noise(0.04, r), 0.006), "bp", 2300, 0.7), 0.4, 0.016);
      contact(y, 0.12, r, 0.135, 1500);
    }),
  },

  // ---------- What they do to you ----------
  volley: {
    level: -25, takes: 3, range: FIGHT, gather: 90,
    make: (r) => mix(0.5, (y) => {
      add(y, whoosh(0.42, 110, 780, r, 0.3), 1.2);
      thump(y, 62, 0.7, 0.045, r);
    }),
  },
  orb: {
    level: -26, takes: 4, range: 32, gather: 90,
    make: (r) => mix(0.6, (y) => {
      add(y, shape(glide(pink(0.5, r), "lp", (t) => 150 + 1500 * Math.exp(-t / 0.07), 0.8), (t) => (1 - Math.exp(-t / 0.003)) * Math.exp(-t / 0.12)), 1.3);
      thump(y, between(r, 58, 68), 0.9, 0.05, r);
      scatter(y, 0.03, 0.4, (k) => 60 * (1 - k), r, (at) => contact(y, 0.1 * Math.abs(r()), r, at, between(r, 1200, 3200)));
    }),
  },
  flash: {
    level: -22, takes: 3, range: FIGHT, gather: 70, must: true,
    make: (r) => mix(0.42, (y) => {
      // Mirror up, mirror down, and the bulb
      for (const [at, a] of [[0, 1], [0.064, 0.75]] as const) {
        contact(y, a, r, at, 3400);
        strike(y, PLASTIC, 880, 0.35 * a, 0.005, r, at);
        contact(y, 0.45 * a, r, at + 0.013, 2300);
      }
      thump(y, 205, 0.8, 0.013, r, 0.003);
      add(y, filt(dying(noise(0.3, r), 0.06), "hp", 5200), 0.16);
    }),
  },
  fuse: {
    level: -20, takes: 2, range: FIGHT, must: true,
    make: (r) => mix(0.6, (y) => {
      // The ratchet, faster and faster
      for (let t = 0, gap = 0.064, k = 0; t < 0.5; t += gap, gap = Math.max(0.013, gap * 0.87), k++) {
        const a = 0.45 + 0.55 * (t / 0.5);
        contact(y, 0.8 * a, r, t, 3000);
        strike(y, STEEL, 1650 * (1 + 0.012 * k), 0.4 * a, 0.007, r, t);
        strike(y, WOOD, 560, 0.25 * a, 0.007, r, t);
      }
    }),
  },
  cuffs: {
    level: -18, takes: 3, range: 60, must: true, wet: 0.22,
    make: (r) => mix(1.1, (y) => {
      add(y, explosion(r, 0.95, 60), 0.9);
      strike(y, STEEL, 740, 0.4, 0.16, r);
      strike(y, STEEL, 1010, 0.28, 0.12, r, 0.035);
      chain(y, r, 0.12, 0.6, 26, 2300, 0.16);
    }),
  },
  bearRoar: {
    level: -17, takes: 2, range: 60, must: true, wet: 0.25,
    make: (r) => roar(r, 1.35),
  },
  elite: {
    level: -19, range: FAR, must: true, tuned: true,
    make: () => mix(1.7, (y) => {
      // Special edition
      for (const at of [0, 0.17]) {
        add(y, brass([43, 50, 55, 58], 0.1, 0.9), 0.8, at);
        add(y, kick(0.9, true), 0.7, at);
      }
      add(y, brass([44, 51, 56, 60, 66], 0.8, 0.9), 0.85, 0.34);
      add(y, kick(1, true), 0.8, 0.34);
      add(y, bari(32, 0.8, 0.8), 0.6, 0.34);
      add(y, ride(0.8, false, 1.2), 0.4, 0.34);
    }),
  },

  // ---------- The new faces in the crowd ----------
  skid: {
    level: -29, takes: 3, range: 26, gather: 90,
    make: (r) => mix(0.42, (y) => {
      // Small wheels on the pavement, and a brake that was never oiled
      const rub = glide(noise(0.34, r), "bp", (t) => between(r, 0.98, 1.02) * (2100 - 2600 * t), 5);
      add(y, shape(rub, (t) => Math.min(1, t / 0.02) * Math.exp(-Math.max(0, t - 0.12) / 0.07) * (0.7 + 0.3 * Math.sin(t * 190))), 0.7);
      add(y, shape(filt(pink(0.3, r), "bp", 520, 0.8), (t) => Math.exp(-t / 0.1)), 0.9);
      add(y, servo(0.22, 330, 120, r), 0.4);
      contact(y, 0.4, r, 0.3, 1700);
    }),
  },
  desk: {
    level: -28, takes: 4, range: 30, gather: 90,
    make: (r) => mix(0.24, (y) => {
      contact(y, 0.5, r, 0, 1700);
      strike(y, WOOD, between(r, 185, 215), 0.8, 0.022, r);
      thump(y, 124, 0.5, 0.024, r);
      contact(y, 0.12, r, between(r, 0.05, 0.08), 2600);
    }),
  },
  deskBreaks: {
    level: -20, takes: 2, range: 44, must: true,
    make: (r) => mix(0.95, (y) => {
      thump(y, 82, 0.9, 0.05, r);
      scatter(y, 0, 0.3, (k) => 60 * (1 - k), r, (at) => {
        contact(y, between(r, 0.3, 1), r, at, between(r, 900, 2600), 0.0032);
        strike(y, WOOD, between(r, 170, 620), between(r, 0.2, 0.7), 0.024, r, at);
      });
      for (const at of [0.34, 0.46]) strike(y, WOOD, between(r, 150, 260), 0.45, 0.03, r, at);
      add(y, paper(0.5, r, 60, 2500), 0.4, 0.18);
    }),
  },
  typing: { level: -33, takes: 4, range: 24, gather: 200, make: (r) => mix(0.5, (y) => keys(y, r, 0, 5)) },
  viral: {
    level: -27, takes: 3, range: 32, gather: 220,
    make: (r) => mix(0.5, (y) => {
      buzz(y, r, 0, 0.5);
      thump(y, 150, 0.25, 0.02, r);
      wet(y, r, 0.3, 0.32, 1, 0.5);
    }),
  },
  boots: {
    level: -20, takes: 2, range: 44, must: true,
    make: (r) => mix(0.85, (y) => {
      // Four pairs of boots stop as one, and the ram goes back
      for (const at of [0, 0.17]) for (let i = 0; i < 4; i++) {
        thump(y, between(r, 84, 104), 0.55, 0.03, r, at + 0.02 * Math.abs(r()));
        contact(y, 0.3, r, at + 0.02 * Math.abs(r()), 1300, 0.004);
      }
      add(y, cloth(0.3, r, 1200), 0.5, 0.05);
      chain(y, r, 0.18, 0.4, 24, 1900, 0.08);
      add(y, gasp(0.24, "ă", 104, r, 0.7, 0.9), 0.75, 0.3);
      add(y, whoosh(0.3, 140, 620, r, 0.6), 0.5, 0.5);
    }),
  },
  ram: {
    level: -18, takes: 2, range: 50, gather: 120, must: true, wet: 0.24,
    make: (r) => mix(1, (y) => {
      thump(y, 58, 1.1, 0.09, r);
      strike(y, STEEL, 240, 0.55, 0.08, r);
      contact(y, 0.8, r, 0, 1200, 0.006);
      scatter(y, 0.05, 0.6, (k) => 50 * (1 - k), r, (at, k) => add(y, filt(dying(noise(0.02, r), 0.005), "bp", between(r, 500, 2000), 1.2), 0.4 * (1 - k), at));
      add(y, gasp(0.3, "u", 98, r, 0.6, 0.9), 0.5, 0.1);
    }),
  },
  bucket: {
    level: -20, takes: 2, range: 34, must: true,
    make: (r) => mix(0.6, (y) => {
      contact(y, 0.5, r, 0, 1500);
      strike(y, PLASTIC, 232, 0.9, 0.05, r);
      thump(y, 118, 0.6, 0.03, r);
      strike(y, STEEL, 880, 0.12, 0.05, r, 0.03);
      strike(y, STEEL, 940, 0.07, 0.04, r, 0.16);
    }),
  },
  newspaper: {
    level: -27, takes: 3, range: 28,
    make: (r) => mix(0.5, (y) => {
      contact(y, 0.5, r, 0, 2100, 0.004);
      add(y, paper(0.36, r, 170, 2900));
      add(y, whoosh(0.22, 260, 1000, r, 0.4), 0.5);
    }),
  },

  // ---------- The bosses ----------
  bossComes: {
    level: -15, range: FAR, must: true, wet: 0.25, tuned: true, solo: true,
    make: (r) => mix(2.9, (y) => {
      add(y, explosion(r, 1.4, 44), 0.7);
      thump(y, 49, 1, 0.22, r);
      add(y, brass([36, 43, 48, 51, 54], 1.7, 0.85, { fall: false }), 0.8, 0.02);
      add(y, bari(24, 1.7, 0.9), 0.6, 0.02);
      add(y, ride(0.9, false, 1.9), 0.35);
      for (let i = 0; i < 9; i++) add(y, snare(0.2 + i * 0.07, true), 0.5, 1.05 + i * 0.075);
      add(y, kick(1, true), 0.8, 1.75);
    }),
  },
  bossDown: {
    level: -15, range: FAR, must: true, wet: 0.25, solo: true,
    make: (r) => mix(2.2, (y) => {
      add(y, explosion(r, 1.7, 40), 0.9);
      add(y, brass([39, 46, 51, 54, 58], 1, 0.8), 0.5, 0.02);
      add(y, wreck(r, 0.9), 0.3, 0.12);
    }),
  },
  slam: {
    level: -15, takes: 2, range: FAR, must: true, wet: 0.3,
    make: (r) => mix(1.4, (y) => {
      thump(y, 37, 1.2, 0.15, r);
      add(y, explosion(r, 1.1, 42), 0.6);
      add(y, cloth(0.5, r, 800), 0.6);
      scatter(y, 0.1, 0.9, (k) => 30 * (1 - k), r, (at, k) => strike(y, WOOD, between(r, 160, 520), 0.22 * (1 - k), 0.02, r, at));
    }),
  },
  charge: {
    level: -19, takes: 2, range: 50, must: true,
    make: (r) => mix(0.95, (y) => {
      add(y, whoosh(0.9, 80, 640, r, 0.5, 0.8), 1.3);
      add(y, shape(filt(pink(0.9, r), "lp", 130), (t) => Math.sin((Math.PI * t) / 0.9)), 1.6);
      thump(y, 50, 0.8, 0.07, r, 0.03);
      thump(y, 54, 0.6, 0.06, r, 0.2);
    }),
  },
  rev: {
    level: -18, takes: 2, range: 60, must: true, wet: 0.24,
    make: (r) => {
      const s = 1.35;
      // Twice to impress, then he means it
      const y = engine(r, s, (t) => 34 + 120 * Math.sin(Math.PI * clamp(t / 0.42, 0, 1)) ** 1.4 + 150 * clamp((t - 0.5) / 0.6, 0, 1) ** 0.8);
      return shape(y, (t) => Math.min(1, t / 0.04) * (0.55 + 0.45 * Math.sin(Math.PI * clamp(t / 0.42, 0, 1)) + 0.45 * clamp((t - 0.45) / 0.3, 0, 1)) * Math.min(1, (s - t) / 0.2));
    },
  },
  crash: {
    level: -15, takes: 2, range: FAR, must: true, wet: 0.28, solo: true,
    make: (r) => mix(1.7, (y) => {
      add(y, wreck(r, 1.4));
      add(y, wreck(r, 0.7), 0.35, 0.34);
      strike(y, STEEL, 390, 0.12, 0.16, r, 0.72);
    }),
  },
  news: {
    level: -21, range: FAR, must: true, tuned: true,
    make: (r) => mix(1.5, (y) => {
      // The bulletin: teleprinter, vibes and a stab
      for (let i = 0; i < 12; i++) contact(y, 0.1 + 0.05 * Math.abs(r()), r, i * 0.052, 2600, 0.0015);
      notes(y, (m, v) => vibes(m, v, 1.3), [[72, 0, 0.6], [72, 0.105, 0.6], [79, 0.21, 0.7], [77, 0.315, 0.75]], 0.8);
      add(y, brass([48, 55, 60, 63], 0.09, 0.7), 0.4);
      add(y, brass([53, 58, 63, 68], 0.35, 0.8), 0.5, 0.315);
      add(y, kick(0.8), 0.5);
      add(y, kick(0.9), 0.6, 0.315);
    }),
  },
  offAir: {
    level: -17, range: FAR, must: true,
    make: (r) => mix(1.5, (y) => {
      const snow = noise(0.85, r);
      let gate = 1;
      for (let i = 0; i < snow.length; i++) {
        if (i % 700 === 0) gate = r() > -0.55 ? 1 : 0.15;
        snow[i]! *= gate * Math.min(1, (snow.length - i) / 9000);
      }
      add(y, filt(filt(snow, "bp", 2400, 0.35), "hp", 500), 0.7);
      thump(y, 104, 0.9, 0.04, r);
      contact(y, 0.8, r, 0, 1900, 0.004);
      // The transformer gives up
      let p = 0;
      const hum = secs(1.1);
      for (let i = 0; i < hum.length; i++) {
        const t = i / SR;
        p += (100 * Math.exp(-Math.max(0, t - 0.35) / 0.5)) / SR;
        hum[i] = (Math.sin(p * Math.PI * 2) + 0.6 * Math.sin(p * Math.PI * 4) + 0.35 * Math.sin(p * Math.PI * 6)) * Math.exp(-t / 0.5);
      }
      add(y, fadeEnd(hum, 0.4), 0.5, 0.25);
    }),
  },
  gavel: {
    level: -17, takes: 3, range: FAR, must: true, wet: 0.34,
    make: (r) => mix(0.75, (y) => {
      for (const [at, a] of [[0, 0.85], [0.18, 0.9], [0.36, 1]] as const) {
        contact(y, 0.5 * a, r, at, 1800);
        strike(y, WOOD, 430, 0.7 * a, 0.024, r, at);
        thump(y, 134, 0.8 * a, 0.035, r, at);
      }
    }),
  },
  expired: {
    level: -19, range: FAR, must: true, tuned: true,
    make: (r) => mix(2.2, (y) => {
      // The file is closed, dust and all, and the piano sighs
      thump(y, 82, 1, 0.06, r);
      add(y, filt(dying(noise(0.08, r), 0.014), "bp", 1300, 0.5), 0.6);
      add(y, paper(0.3, r, 60, 2400), 0.4, 0.04);
      add(y, whoosh(0.5, 200, 700, r, 0.2), 0.4, 0.02);
      notes(y, (m, v) => rhodes(m, v, 1.7), [[72, 0.3, 0.45], [68, 0.4, 0.42], [65, 0.5, 0.42], [64, 0.62, 0.5], [55, 0.62, 0.45], [48, 0.62, 0.5]], 0.7);
    }),
  },
  iliescu: {
    level: -16, range: FAR, must: true, wet: 0.35, solo: true,
    make: (r) => mix(3.4, (y) => {
      // The clock on the tower
      contact(y, 0.4, r, 0, 900, 0.008);
      strike(y, BELL, 131, 0.8, 1.05, r);
      thump(y, 45, 0.7, 0.16, r);
      for (const at of [0.55, 1.1, 1.65]) {
        contact(y, 0.1, r, at, 2300);
        strike(y, WOOD, 900, 0.06, 0.012, r, at);
      }
    }),
  },
  clock: {
    level: -22, takes: 3, range: 50, gather: 90,
    make: (r) => mix(0.9, (y) => {
      strike(y, BELL, between(r, 470, 540), 0.3, 0.2, r);
      thump(y, 88, 0.7, 0.04, r);
      for (let i = 0; i < 7; i++) contact(y, 0.16, r, 0.05 + i * 0.028, 2600);
    }),
  },
  tick: {
    level: -21, takes: 2, range: FAR, must: true, wet: 0.24,
    make: (r) => mix(0.2, (y) => {
      contact(y, 0.5, r, 0, 2500);
      strike(y, WOOD, 1080, 0.5, 0.011, r);
      strike(y, STEEL, 2350, 0.08, 0.018, r);
      thump(y, 190, 0.3, 0.011, r);
    }),
  },

  // ---------- The city ----------
  score: {
    level: -24, range: FAR, tuned: true,
    make: () => mix(1.5, (y) => {
      notes(y, (m, v) => vibes(m, v, 1.4), [[75, 0, 0.55], [79, 0.095, 0.65]], 1);
      add(y, brush(0.6), 0.4);
    }),
  },
  chest: {
    level: -23, takes: 2, range: FIGHT,
    make: (r) => mix(1.1, (y) => {
      // A hinge nobody has oiled
      const creak = secs(0.34);
      for (let t = 0; t < 0.32; t += 1 / (46 + 170 * (t / 0.32) + 14 * r())) contact(creak, 0.6 + 0.3 * r(), r, t, 1100, 0.0016);
      filt(filt(creak, "pk", 410, 6, 14), "pk", 930, 7, 12);
      add(y, level(creak, 0.5));
      thump(y, 116, 0.7, 0.035, r, 0.35);
      strike(y, WOOD, 240, 0.3, 0.025, r, 0.35);
      for (let i = 0; i < 9; i++) strike(y, COIN, between(r, 2700, 3700), 0.14 * between(r, 0.5, 1), 0.04, r, 0.4 + 0.4 * Math.abs(r()));
    }),
  },
  xerox: {
    level: -25, range: 34,
    make: (r) => mix(1.15, (y) => {
      const lamp = glide(noise(0.75, r), "bp", (t) => 700 + 1500 * Math.sin((Math.PI * t) / 0.75), 2.2);
      add(y, shape(lamp, (t) => Math.min(1, t / 0.08, (0.75 - t) / 0.08)), 0.4);
      add(y, servo(0.75, 116, 122, r), 0.35);
      thump(y, 140, 0.5, 0.022, r, 0.74);
      contact(y, 0.4, r, 0.74, 1700);
      add(y, paper(0.22, r, 90, 2700), 0.8, 0.82);
    }),
  },
  grill: {
    level: -23, range: FIGHT,
    make: (r) => mix(1.6, (y) => {
      add(y, shape(glide(pink(0.6, r), "lp", (t) => 250 + 1500 * Math.sin(Math.min(1, t / 0.3) * Math.PI), 0.8), (t) => Math.sin((Math.PI * t) / 0.6)), 1.1);
      scatter(y, 0.15, 1.55, (k) => 300 * Math.sin(Math.PI * k) ** 0.6, r, (at) => add(y, filt(dying(noise(0.008, r), 0.0014), "hp", 2600), 0.5 * Math.abs(r()) ** 2, at));
      add(y, shape(filt(noise(1.4, r), "bp", 5200, 0.5), (t) => Math.sin((Math.PI * t) / 1.4)), 0.08, 0.15);
    }),
  },
  horn: {
    level: -15, range: 130, must: true, wet: 0.45, solo: true,
    make: (r) => mix(2.1, (y) => {
      for (const [at, long] of [[0, 0.5], [0.72, 1.15]] as const) {
        const x = secs(long + 0.18);
        for (const f of [311, 370, 466]) {
          saw(x, f, 0.4, r, -60);
          saw(x, f * 1.003, 0.25, r, -40);
        }
        speak(x, 500, 2300, 0.05, 6, 0.8);
        filt(x, "pk", 620, 1.2, 6);
        filt(x, "pk", 1500, 1.4, 4);
        add(x, filt(pink(long + 0.18, r), "bp", 1100, 0.6), 0.25);
        shape(x, (t) => (1 - Math.exp(-t / 0.045)) * (t > long ? Math.exp(-(t - long) / 0.05) : 1));
        add(y, filt(drive(level(x, 0.9), 1.6), "lp", 3800), 1, at);
      }
    }),
  },
  metro: {
    level: -25, range: FIGHT, tuned: true,
    make: (r) => mix(1.8, (y) => {
      notes(y, (m, v) => vibes(m, v, 1.5), [[76, 0, 0.5], [72, 0.3, 0.5]], 0.8);
      add(y, shape(filt(noise(0.7, r), "bp", 3000, 0.6), (t) => (1 - Math.exp(-t / 0.02)) * Math.exp(-t / 0.2)), 0.28, 0.75);
      thump(y, 96, 0.6, 0.035, r, 1.2);
      contact(y, 0.25, r, 1.2, 1200, 0.004);
    }),
  },
  lose: {
    level: -21, range: FAR,
    make: () => mix(2.1, (y) => {
      // The trumpet knew it all along
      for (const [m, at, dur, fall] of [[58, 0, 0.2, 40], [57, 0.27, 0.2, 40], [56, 0.54, 0.2, 40], [55, 0.81, 0.9, 260]] as const) add(y, trumpet(m, dur, 0.75, { fall, scoop: 80 }), 0.9, at);
      add(y, brush(0.7), 0.3);
      add(y, brush(0.7), 0.3, 0.27);
      add(y, brush(0.7), 0.3, 0.54);
      add(y, kick(0.8), 0.6, 0.81);
      add(y, bass(31, 0.8, 1.2), 0.5, 0.81);
    }),
  },
  win: {
    level: -16, range: FAR, must: true, wet: 0.24, tuned: true,
    make: () => mix(3.2, (y) => {
      for (const [chord, at, dur] of [[[56, 60, 63, 68], 0, 0.11], [[56, 60, 63, 68], 0.2, 0.11], [[58, 62, 65, 70], 0.4, 0.3], [[52, 55, 60, 64, 67], 0.8, 1.3]] as const) add(y, brass(chord, dur, 0.85), 0.8, at);
      notes(y, (m, v) => trumpet(m, 0.17, v), [[67, 0.4, 0.7], [70, 0.6, 0.7]], 0.6);
      add(y, trumpet(76, 1.2, 0.85), 0.7, 0.8);
      for (const at of [0, 0.4]) add(y, kick(0.8), 0.6, at);
      add(y, kick(1, true), 0.8, 0.8);
      add(y, ride(0.9, true, 1.9), 0.5, 0.8);
      add(y, bass(32, 0.8, 0.4), 0.6);
      add(y, bass(34, 0.8, 0.4), 0.6, 0.4);
      add(y, bass(36, 0.95, 2), 0.8, 0.8);
      add(y, bari(36, 1.2, 0.7), 0.35, 0.8);
    }),
  },

  // ---------- Heard only here: steps, and your own heart ----------
  stepStone: {
    level: -44, takes: 6, range: 15,
    make: (r) => mix(0.13, (y) => {
      contact(y, 0.5, r, 0, between(r, 1200, 1700), 0.0022);
      thump(y, between(r, 130, 160), 0.5, 0.011, r);
      add(y, filt(shape(pink(0.06, r), (t) => Math.sin((Math.PI * t) / 0.06)), "bp", 2300, 0.8), 0.22, 0.025);
    }),
  },
  stepGrass: {
    level: -45, takes: 6, range: 14,
    make: (r) => mix(0.16, (y) => {
      add(y, paper(0.1, r, 240, 2100), 0.6);
      add(y, filt(shape(pink(0.09, r), (t) => Math.sin((Math.PI * t) / 0.09)), "bp", 1100, 0.6), 0.7);
      thump(y, 100, 0.35, 0.014, r);
    }),
  },
  stepWater: {
    level: -36, takes: 5, range: 20,
    make: (r) => mix(0.4, (y) => {
      add(y, shape(filt(pink(0.2, r), "lp", 1700), (t) => Math.sin((Math.PI * t) / 0.2)), 0.7);
      wet(y, r, 0.02, 0.24, 5, 0.6);
    }),
  },
  heartbeat: {
    level: -24, range: FAR, must: true,
    make: (r) => filt(mix(0.6, (y) => {
      thump(y, 50, 1, 0.055, r);
      thump(y, 46, 0.75, 0.06, r, 0.21);
    }), "lp", 260),
  },

  // ---------- What the press lets out before it does something ----------
  askReporter: {
    // One, two: is this thing on?
    level: -31, takes: 4, range: 22,
    make: (r) => overSpeaker(mix(0.55, (y) => {
      for (const at of [0, between(r, 0.15, 0.2)]) {
        thump(y, 170, 0.9, 0.018, r, at);
        add(y, filt(dying(pink(0.05, r), 0.01), "bp", 1300, 0.7), 0.7, at);
      }
      add(y, cloth(0.14, r), 0.3, 0.2);
      feedback(y, between(r, 1500, 1900), 0.05, 0.27);
    })),
  },
  aimPaparazzi: {
    // Focus, and the flash fills up for as long as you have to get out of the circle
    level: -23, takes: 2, range: 30, must: true,
    make: (r) => mix(0.7, (y) => {
      add(y, servo(0.09, 430, 520, r), 0.7);
      add(y, servo(0.07, 560, 480, r), 0.6, 0.13);
      let p = 0;
      let wander = 0;
      const coil = secs(0.66);
      for (let i = 0; i < coil.length; i++) {
        const k = i / coil.length;
        wander += (r() - wander) * 0.003;
        p += ((3300 + 3600 * k ** 1.3) * (1 + 0.5 * wander)) / SR;
        coil[i] = Math.sin(p * Math.PI * 2) * k ** 1.6;
      }
      add(y, shape(coil, (t) => Math.min(1, (0.66 - t) / 0.03)), 0.16);
      const fizz = glide(noise(0.66, r), "bp", (t) => 2200 + 3800 * (t / 0.66), 1.6);
      add(y, shape(fizz, (t) => (t / 0.66) ** 1.7 * Math.min(1, (0.66 - t) / 0.03)), 0.5);
      for (let i = 0; i < 9; i++) contact(y, 0.1 + 0.03 * i, r, 0.24 + 0.36 * (1 - (1 - i / 9) ** 1.7), 3600, 0.0014);
    }),
  },
  askAnchor: {
    // The papers, squared on the desk
    level: -30, takes: 3, range: 22,
    make: (r) => mix(0.5, (y) => {
      for (const at of [0, 0.2]) {
        strike(y, WOOD, between(r, 225, 260), 0.6, 0.02, r, at);
        add(y, filt(dying(noise(0.04, r), 0.006), "bp", 1900, 0.6), 0.5, at);
      }
      add(y, paper(0.16, r, 100, 2500), 0.4, 0.03);
      add(y, shape(filt(filt(pink(0.5, r), "lp", 300), "hp", 90), (t) => Math.sin((Math.PI * t) / 0.5)), 0.4);
    }),
  },
  aimCameraman: {
    level: -29, takes: 3, range: 26, must: true,
    make: (r) => mix(0.5, (y) => {
      contact(y, 0.4, r, 0, 2400);
      add(y, servo(0.36, 205, 300, r), 0.8, 0.02);
      contact(y, 0.5, r, 0.4, 1900);
    }),
  },
  aimEditor: {
    // The front page, unfolded like a whip
    level: -21, takes: 3, range: 40, must: true,
    make: (r) => mix(0.85, (y) => {
      contact(y, 1, r, 0, 1900, 0.005);
      thump(y, 118, 0.5, 0.022, r);
      add(y, paper(0.32, r, 230, 2500), 0.9);
      add(y, whoosh(0.5, 130, 900, r, 0.7), 1.1, 0.2);
      add(y, gasp(0.4, "ă", 82, r, 0.8, 0.85), 0.8, 0.02);
    }),
  },
  askCocalar: {
    // Gold chain, and the bass from a car round the corner
    level: -30, takes: 3, range: 24,
    make: (r) => mix(0.6, (y) => {
      chain(y, r, 0, 0.26, 34, 3600, 0.16);
      thump(y, 54, 0.9, 0.07, r);
      thump(y, 54, 0.8, 0.07, r, 0.24);
    }),
  },

  askTroll: { level: -32, takes: 3, range: 20, make: (r) => mix(0.8, (y) => { keys(y, r, 0, 8); contact(y, 0.5, r, 0.72, 2000); }) },
  askVoter: {
    // The handle of the bucket, slippers, and a sigh
    level: -28, takes: 3, range: 24,
    make: (r) => mix(0.7, (y) => {
      strike(y, STEEL, 760, 0.16, 0.05, r);
      strike(y, STEEL, 700, 0.1, 0.05, r, 0.2);
      add(y, gasp(0.4, "ă", 205, r, 0.4), 0.6, 0.12);
      add(y, cloth(0.3, r, 1400), 0.5, 0.05);
    }),
  },
  wind: {
    // A gust, and iron turning on iron: somebody is about to change his mind
    level: -20, takes: 2, range: FAR, must: true,
    make: (r) => mix(1.3, (y) => {
      add(y, whoosh(1.2, 180, 760, r, 0.55, 0.8), 1.1);
      const creak = secs(0.7);
      for (let t = 0; t < 0.62; t += 1 / (30 + 120 * Math.sin((Math.PI * t) / 0.62) + 10 * r())) contact(creak, 0.6 + 0.3 * r(), r, t, 1500, 0.0014);
      filt(filt(creak, "pk", 640, 7, 14), "pk", 1420, 8, 12);
      add(y, level(creak, 0.45), 1.9, 0.35);
      strike(y, STEEL, 1150, 0.12, 0.06, r, 1.02);
    }),
  },

  // ---------- And when they go down: a breath, a body, and what they were carrying ----------
  fallTroll: {
    level: -25, takes: 3, range: 34,
    make: (r) => mix(0.9, (y) => {
      add(y, gasp(0.24, "ă", between(r, 190, 220), r, 0.5, 1.05), 0.6);
      bodyFalls(y, r, 0.2);
      // The laptop did not survive either
      contact(y, 0.7, r, 0.3, 2300);
      strike(y, PLASTIC, 380, 0.5, 0.016, r, 0.3);
      add(y, shards(0.2, r, 70), 0.3, 0.31);
      keys(y, r, 0.36, 4);
    }),
  },
  fallBot: {
    level: -31, takes: 4, range: 26,
    make: (r) => mix(0.4, (y) => {
      contact(y, 0.6, r, 0, 2600);
      strike(y, PLASTIC, between(r, 560, 760), 0.5, 0.012, r);
      add(y, shards(0.12, r, 90), 0.4, 0.004);
      thump(y, 160, 0.35, 0.016, r, 0.01);
    }),
  },
  fallMasked: {
    level: -25, takes: 3, range: 36,
    make: (r) => mix(1, (y) => {
      add(y, gasp(0.22, "u", between(r, 96, 112), r, 0.5, 0.88), 0.55);
      bodyFalls(y, r, 0.2, 1.3);
      strike(y, STEEL, between(r, 300, 340), 0.45, 0.07, r, 0.3);
      contact(y, 0.5, r, 0.3, 1500);
      strike(y, STEEL, 330, 0.2, 0.06, r, 0.47);
    }),
  },
  fallReporter: {
    level: -28, takes: 4, range: 30,
    make: (r) => mix(0.75, (y) => {
      add(y, gasp(0.2, vowel(r, ["a", "ă"]), between(r, 170, 215), r, 0.45), 0.55);
      bodyFalls(y, r, 0.2);
      // The microphone is still on
      const drop = secs(0.3);
      thump(drop, 190, 0.8, 0.018, r);
      contact(drop, 0.5, r, 0, 1500);
      thump(drop, 230, 0.4, 0.012, r, 0.07);
      feedback(drop, between(r, 1700, 2200), 0.05, 0.08);
      add(y, overSpeaker(drop), 0.32, 0.33);
    }),
  },
  fallPaparazzi: {
    level: -28, takes: 4, range: 30,
    make: (r) => mix(0.7, (y) => {
      add(y, gasp(0.17, vowel(r, ["ă", "i"]), between(r, 190, 235), r, 0.4, 1.1), 0.5);
      bodyFalls(y, r, 0.19, 0.85);
      contact(y, 0.6, r, 0.25, 2500);
      strike(y, PLASTIC, 540, 0.4, 0.012, r, 0.25);
      add(y, shards(0.18, r, 80), 0.32, 0.255);
      strike(y, PLASTIC, 820, 0.12, 0.007, r, 0.42);
    }),
  },
  fallAnchor: {
    level: -25, takes: 4, range: 34,
    make: (r) => mix(1, (y) => {
      add(y, gasp(0.26, vowel(r, ["o", "u"]), between(r, 92, 112), r, 0.5, 0.9), 0.55);
      bodyFalls(y, r, 0.24, 1.2);
      // There goes the studio
      for (const at of [0.21, 0.27, 0.36, 0.41, 0.55]) {
        strike(y, WOOD, between(r, 130, 330), 0.7, 0.036, r, at);
        contact(y, 0.35, r, at, 1300, 0.004);
      }
      add(y, paper(0.45, r, 55, 2500), 0.35, 0.38);
    }),
  },
  fallCameraman: {
    level: -27, takes: 4, range: 30,
    make: (r) => mix(0.8, (y) => {
      add(y, gasp(0.2, vowel(r, ["u", "ă"]), between(r, 115, 140), r, 0.45), 0.5);
      bodyFalls(y, r, 0.2, 1.05);
      strike(y, STEEL, 310, 0.16, 0.035, r, 0.27);
      strike(y, PLASTIC, 300, 0.6, 0.018, r, 0.27);
      add(y, filt(dying(noise(0.1, r), 0.02), "bp", 1200, 0.5), 0.6, 0.27);
      strike(y, PLASTIC, 640, 0.2, 0.01, r, 0.4);
    }),
  },
  fallEditor: {
    level: -20, takes: 2, range: 50, must: true,
    make: (r) => mix(1.7, (y) => {
      add(y, gasp(0.55, "a", 84, r, 0.75, 0.84), 1);
      bodyFalls(y, r, 0.42, 1.55);
      thump(y, 42, 0.9, 0.09, r, 0.47);
      add(y, paper(0.8, r, 110, 2700), 0.5, 0.42);
      // The crown spins down on the asphalt
      for (let t = 0.56, gap = 0.17, k = 0; t < 1.5 && gap > 0.012; t += gap, gap *= 0.83, k++) strike(y, STEEL, 690, 0.2 * 0.93 ** k, 0.06, r, t);
    }),
  },
  fallCocalar: {
    level: -28, takes: 4, range: 30,
    make: (r) => mix(0.7, (y) => {
      add(y, gasp(0.18, vowel(r, ["a", "u"]), between(r, 140, 170), r, 0.45), 0.5);
      bodyFalls(y, r, 0.19, 0.95);
      chain(y, r, 0.22, 0.42, 40, 3500, 0.16);
      for (let i = 0; i < 3; i++) strike(y, COIN, between(r, 2800, 3500), 0.1, 0.03, r, 0.3 + 0.16 * Math.abs(r()));
    }),
  },
  fallHandcuff: {
    level: -27, takes: 4, range: 30,
    make: (r) => mix(0.6, (y) => {
      for (const [at, a] of [[0, 1], [0.1, 0.6], [0.165, 0.4], [0.21, 0.28], [0.24, 0.2]] as const) {
        contact(y, 0.5 * a, r, at, 2800);
        strike(y, STEEL, between(r, 1050, 1500), 0.5 * a, 0.04, r, at);
      }
      chain(y, r, 0.02, 0.32, 44, 2700, 0.14);
    }),
  },
  fallCrowd: {
    // Many at once, after a Special
    level: -18, takes: 3, range: 44, wet: 0.22,
    make: (r) => mix(1.5, (y) => {
      for (let i = 0; i < 8; i++) add(y, gasp(between(r, 0.16, 0.3), vowel(r, ["a", "ă", "o", "u"]), between(r, 95, 220), r, 0.45), 0.34, 0.16 * Math.abs(r()));
      for (let i = 0; i < 11; i++) {
        thump(y, between(r, 54, 92), between(r, 0.4, 0.8), between(r, 0.035, 0.06), r, 0.17 + 0.45 * Math.abs(r()));
        if (i % 2) strike(y, i % 4 === 1 ? WOOD : PLASTIC, between(r, 180, 620), 0.3, 0.02, r, 0.22 + 0.5 * Math.abs(r()));
      }
      add(y, cloth(0.7, r, 1200), 0.9, 0.12);
      add(y, shards(0.35, r, 50), 0.16, 0.3);
      add(y, shape(filt(pink(0.9, r), "lp", 170), (t) => Math.sin((Math.PI * t) / 0.9)), 1.2, 0.14);
    }),
  },
};

/** One sound, ready to be played. `take` picks which of its versions. */
export function cook(id: SoundId, take = 0): Wave {
  const { level: loud, wet: back = 0.12, tuned, make } = RECIPES[id];
  let seed = 17 + take * 7919;
  for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  const r = rng(seed);
  const dry = make(r);
  fadeEnd(dry, Math.min(0.4, (dry.length / SR) * 0.18));
  // The band plays in a hall, the big things echo down the boulevard, the small ones only off the nearest wall
  const y = filt(filt(street(dry, r, back, tuned ? 1.3 : back >= 0.2 ? 0.9 : 0.35), "hp", 30), "lp", 10500);
  return trim(seem(y, loud));
}

/** Leaves out the end that nobody would hear. */
function trim(x: Wave): Wave {
  const floor = peakOf(x) * 0.0012;
  let end = x.length;
  while (end > 1 && Math.abs(x[end - 1]!) < floor) end--;
  return fadeEnd(x.slice(0, Math.min(x.length, end + Math.round(0.03 * SR))), 0.03);
}

// ---------- What never stops ----------

/** The horde: feet and mouths. The city: traffic, trees, water. */
export type BedId = "feet" | "murmur" | "streets" | "trees" | "water";

export const BEDS: Record<BedId, { level: number; make: (r: Dice) => Wave }> = {
  feet: {
    level: -30,
    make: (r) => mix(3.6, (y) => {
      const steps = Array.from({ length: 7 }, () => RECIPES.stepStone.make(r));
      scatter(y, 0, 3.4, () => 30, r, (at) => add(y, steps[Math.floor(Math.abs(r()) * 6.99)]!, between(r, 0.3, 1), at));
      filt(y, "lp", 2600);
    }),
  },
  murmur: { level: -33, make: (r) => crowd(r, 6.6, 15) },
  streets: {
    level: -36,
    make: (r) => mix(13, (y) => {
      // Traffic behind the houses, and now and then a car on this side of them
      const far = filt(filt(pink(13, r), "lp", 330), "hp", 45);
      let slow = 0;
      for (let i = 0; i < far.length; i++) {
        slow += (r() - slow) * 0.00004;
        far[i]! *= 1 + 26 * clamp(slow, -0.03, 0.03);
      }
      add(y, far, 1.4);
      for (const [at, long, f] of [[0.8, 3.6, 760], [5.2, 4.2, 620], [9.1, 3.2, 840]] as const) {
        const tyres = filt(filt(pink(long, r), "bp", f, 0.7), "lp", 2200);
        add(y, shape(tyres, (t) => Math.sin((Math.PI * t) / long) ** 3), 0.55, at);
      }
    }),
  },
  trees: {
    level: -39,
    make: (r) => mix(13, (y) => {
      // Leaves, when the wind feels like it
      const leaves = filt(filt(pink(13, r), "bp", 2600, 0.5), "lp", 5200);
      const gusts = Array.from({ length: 9 }, (_, k) => [1.5 * k + between(r, -0.4, 0.4), between(r, 0.5, 1.1), Math.abs(r())] as const);
      shape(leaves, (t) => 0.12 + gusts.reduce((sum, [at, wide, much]) => sum + much * Math.exp(-(((t - at) / wide) ** 2)), 0));
      add(y, leaves, 0.4);
      // Sparrows, further off than you think
      for (let b = 0; b < 9; b++) {
        const at = between(r, 0.3, 11.6);
        const f = between(r, 2900, 4300);
        const n = 2 + Math.floor(Math.abs(r()) * 5);
        const a = between(r, 0.08, 0.3);
        for (let k = 0; k < n; k++) {
          const s = between(r, 0.04, 0.09);
          const x = secs(s);
          let p = 0;
          const bend = between(r, -0.28, 0.34);
          for (let i = 0; i < x.length; i++) {
            const u = i / x.length;
            p += (f * (1 + bend * Math.sin(Math.PI * u))) / SR;
            x[i] = Math.sin(p * Math.PI * 2) * Math.sin(Math.PI * u) ** 1.5;
          }
          add(y, x, a, at + k * between(r, 0.1, 0.15));
          add(y, x, a * 0.35, at + k * 0.12 + 0.06);
        }
      }
    }),
  },
  water: {
    level: -34,
    make: (r) => mix(7, (y) => {
      add(y, filt(filt(pink(7, r), "bp", 620, 0.5), "lp", 2600), 0.6);
      wet(y, r, 0, 6.8, 90, 0.5);
    }),
  },
};

/** People talking all at once, none of them to be understood: mouths moving from vowel to vowel, a room away. */
function crowd(r: Dice, s: number, people: number): Wave {
  const y = secs(s);
  const vowels = [[700, 1150], [520, 860], [330, 760], [500, 1700], [300, 2050], [540, 1300]] as const;
  for (let who = 0; who < people; who++) {
    const f0 = between(r, 88, 215);
    const rate = between(r, 3.6, 5.4);
    const loud = between(r, 0.35, 1);
    const x = secs(s);
    let phase = 0;
    let f = f0;
    let speaking = 1;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      if (i % 5000 === 0) {
        f = f0 * between(r, 0.86, 1.2);
        speaking = r() > -0.5 ? 1 : 0;
      }
      phase += f / SR;
      const p = phase % 1;
      const pulse = p < 0.6 ? Math.sin((Math.PI * p) / 0.6) ** 2 - 0.3 : -0.3;
      x[i] = (pulse + 0.35 * r()) * speaking * (0.25 + 0.75 * Math.sin(Math.PI * t * rate + who) ** 2);
    }
    let one: readonly [number, number] = vowels[who % 6]!;
    let two: readonly [number, number] = one;
    const mouth = (k: 0 | 1) => (t: number): number => {
      const syllable = t * rate;
      const u = syllable % 1;
      const n = Math.floor(syllable);
      one = vowels[(n * 7 + who * 3) % 6]!;
      two = vowels[((n + 1) * 7 + who * 3) % 6]!;
      return one[k] + (two[k] - one[k]) * u;
    };
    add(y, glide(x.slice() as Wave, "bp", mouth(0), 4), loud);
    add(y, glide(x, "bp", mouth(1), 5), loud * 0.45);
  }
  return filt(filt(y, "hp", 150), "lp", 1900);
}

export function cookBed(id: BedId): Wave {
  let seed = 4242;
  for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  return seem(loopEnds(BEDS[id].make(rng(seed)), 0.5), BEDS[id].level);
}
