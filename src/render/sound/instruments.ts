import { add, clamp, drive, fadeEnd, filt, hz, level, loopEnds, noise, ping, rng, secs, shape, SR, type Dice, type Wave } from "./dsp";

// The band from Dragon Arena (src/music/instruments.js), brought over: double bass, brushes, an electric piano, vibes, a muted
// trumpet, baritone sax and a small brass section. New here is the țambal, because this one plays in București.
// Every function returns one note. They play the music (music/band.ts), and the little fanfares of the game too, so that a
// level gained belongs to the same evening as the rest.

const TAU = Math.PI * 2;
const bump = (f: number, at: number, octaves: number): number => Math.exp(-(Math.log2(f / at) ** 2) / (2 * octaves * octaves));
/** Fades by exp(-t / tau). */
const dying = (x: Wave, tau: number): Wave => shape(x, (t) => Math.exp(-t / tau));

/** Plucked double bass: a string (a delay line that dulls and dies), then the wooden body. */
export function bass(m: number, v = 0.8, len = 2.2): Wave {
  const r = rng(m * 97 + 5);
  const f = hz(m);
  const y = secs(len);
  const damp = clamp(0.76 - (m - 28) * 0.007, 0.5, 0.8);
  const P = SR / f - damp / (1 - damp);
  const g = 10 ** (-3 / (f * clamp(3.6 - (m - 28) * 0.06, 1.6, 3.6)));
  const pluck = new Float32Array(Math.ceil(P) + 2) as Wave;
  const beta = 0.31;
  for (let i = 0; i < pluck.length; i++) pluck[i] = (i < beta * P ? 1 : -beta / (1 - beta)) + r() * 0.22 * v;
  filt(pluck, "lp", 520 + 1500 * v);
  filt(pluck, "lp", 900 + 2300 * v);
  let lp = 0;
  for (let i = 0; i < y.length; i++) {
    const p = P * (1 - 0.005 * Math.exp(-i / (0.035 * SR)));
    const whole = Math.floor(p);
    const part = p - whole;
    const a = i - whole;
    const back = a > 0 ? y[a]! * (1 - part) + (a > 1 ? y[a - 1]! * part : 0) : 0;
    lp += (back - lp) * (1 - damp);
    y[i] = (i < pluck.length ? pluck[i]! : 0) + lp * g;
  }
  filt(y, "hp", 34);
  filt(y, "pk", 104, 3, 3);
  filt(y, "pk", 215, 2, 5);
  filt(y, "pk", 430, 1.6, 7);
  filt(y, "pk", 860, 1.3, 7);
  filt(y, "lp", 3600);
  level(y, 0.9);
  add(y, filt(dying(noise(0.03, r), 0.006), "bp", 1150, 0.9), 0.5 * v);
  // A few overtones more, so that it can be heard on small speakers, which do not play the deep notes
  drive(y, 2.4);
  return fadeEnd(level(y, 0.85), 0.05);
}

/** Electric piano: the harder it is hit, the more it barks. */
export function rhodes(m: number, v = 0.6, len = 3.6): Wave {
  const f = hz(m);
  const y = secs(len);
  const w = (TAU * f) / SR;
  const tau = clamp(1.9 * (262 / f) ** 0.5, 0.7, 2.6);
  const bark = 0.25 + 1.5 * v * v * clamp((262 / f) ** 0.4, 0.6, 1.5);
  for (let i = 0; i < y.length; i++) {
    const t = i / SR;
    const s = Math.sin(w * i + bark * Math.exp(-t / 0.42) * Math.sin(w * i)) * Math.exp(-t / tau);
    y[i] = (1 - Math.exp(-t / 0.0016)) * (s + 0.22 * s * s * v);
  }
  ping(y, f * 7.03, 0.11 * v + 0.02, 0.09, 0.3);
  ping(y, f * 14.1, 0.05 * v, 0.03, 1.1);
  ping(y, f * 2.003, 0.07, 0.5, 0.7);
  filt(y, "hp", 60);
  filt(y, "lp", 1700 + 3800 * v);
  return fadeEnd(level(y, 0.8), 0.25);
}

/** Vibraphone: a metal bar rings at 1 : 4 : 10, and a motor makes it tremble. */
export function vibes(m: number, v = 0.6, len = 4): Wave {
  const r = rng(m * 31 + 7);
  const f = hz(m);
  const y = secs(len);
  ping(y, f, 1, clamp(1.5 * (440 / f) ** 0.6, 0.6, 2.2), 0, 0.0022);
  ping(y, f * 3.98, 0.17 * v + 0.03, 0.34, 0.4, 0.0012);
  ping(y, f * 10.6, 0.05 * v, 0.05, 0.9, 0.0008);
  add(y, filt(dying(noise(0.02, r), 0.004), "lp", 900), 0.35 * v);
  shape(y, (t) => 1 - 0.32 * (0.5 - 0.5 * Math.cos(TAU * 5.1 * t)));
  return fadeEnd(level(y, 0.8), 0.3);
}

/** Țambal: three strings to a note, never quite in tune with each other, struck by a hammer wrapped in cotton. */
export function tambal(m: number, v = 0.6, len = 1.4): Wave {
  const r = rng(m * 43 + 11);
  const f = hz(m);
  const y = secs(len);
  const K = Math.min(22, Math.floor(8200 / f));
  const tau = clamp(1.15 * (262 / f) ** 0.55, 0.32, 2);
  for (let k = 1; k <= K; k++) {
    // Steel is stiff, so the overtones sit a little high; the hammer lands near the end of the string and leaves some out
    const fk = k * f * Math.sqrt(1 + 0.00035 * k * k);
    const a = (Math.abs(Math.sin(Math.PI * k * 0.13)) / k ** 0.75) * Math.exp(-fk / (2100 + 3600 * v));
    // High up, two strings sound like three
    const strings = k > 6 ? [-1.7, 2.1] : [-1.7, 0.4, 2.1];
    for (const cents of strings) ping(y, fk * 2 ** (cents / 1200), a / strings.length, tau / (1 + 0.28 * (k - 1)), r() * 0.8, 0.0007);
  }
  level(y, 0.8);
  // The hammer, and the box answering
  add(y, filt(dying(noise(0.02, r), 0.0022), "bp", 2600, 0.7), 0.4 * v);
  ping(y, 176, 0.13 * v, 0.022, 0, 0.0008);
  ping(y, 392, 0.09 * v, 0.014, 0.4, 0.0008);
  filt(y, "hp", 110);
  filt(y, "lp", 7800);
  return fadeEnd(level(y, 0.8), 0.15);
}

/** Trumpet with a Harmon mute: a weak bottom, a nose, and a vibrato that arrives late. */
export function trumpet(m: number, dur: number, v = 0.6, { scoop = 45, fall = 0 } = {}): Wave {
  const r = rng(m * 53 + Math.round(dur * 100));
  const f = hz(m);
  const y = secs(dur + 0.14);
  const K = Math.min(26, Math.floor(8500 / f));
  const amp = Array.from({ length: K }, (_, k) => {
    const h = f * (k + 1);
    return (k + 1) ** -0.4 * (0.13 + bump(h, 1500, 0.36) + 0.6 * bump(h, 2700, 0.26) + 0.3 * bump(h, 4600, 0.3)) * Math.exp(-h / 7000);
  });
  let phase = 0;
  let drift = 0;
  for (let i = 0; i < y.length; i++) {
    const t = i / SR;
    const on = 1 - Math.exp(-t / 0.028);
    const off = t > dur ? Math.exp(-(t - dur) / 0.035) : 1;
    drift += (r() * 5 - drift) * 0.0009;
    const vibrato = 17 * clamp((t - 0.28) / 0.45, 0, 1) * Math.sin(TAU * 5.3 * t);
    const droop = fall * clamp((t - dur * 0.35) / (dur * 0.65), 0, 1) ** 2;
    phase += (TAU * f * 2 ** ((vibrato + drift - droop - scoop * Math.exp(-t / 0.045)) / 1200)) / SR;
    const e = on * off * (0.86 + 0.14 * Math.min(1, t / 0.4)) * (1 + 0.05 * Math.sin(TAU * 5.3 * t));
    let s = 0;
    for (let k = 0; k < K; k++) s += amp[k]! * e ** (1 + k * 0.05) * Math.sin(phase * (k + 1) + k * 1.7);
    y[i] = s;
  }
  const air = shape(noise(dur + 0.14, r), (t) => (0.25 + 1.2 * Math.exp(-t / 0.02)) * (1 - Math.exp(-t / 0.006)) * (t > dur ? Math.exp(-(t - dur) / 0.03) : 1));
  level(y, 0.8);
  add(y, filt(air, "bp", 3000, 0.7), 0.05);
  filt(y, "lp", 5200);
  return fadeEnd(level(y, 0.7 + 0.1 * v), 0.02);
}

/** A sawtooth with its corner rounded, so that it does not scratch. `slide` cents at the start, a droop over the last `end` samples. */
export function saw(y: Wave, f: number, a: number, r: Dice, slide = 0, end = 0): void {
  let p = Math.abs(r());
  const n = y.length;
  for (let i = 0; i < n; i++) {
    const fall = end && i > n - end ? (i - (n - end)) / end : 0;
    const d = (f * 2 ** ((slide * Math.exp(-i / (0.03 * SR)) - 260 * fall * fall) / 1200)) / SR;
    let s = 2 * p - 1;
    if (p < d) {
      const t = p / d;
      s -= t + t - t * t - 1;
    } else if (p > 1 - d) {
      const t = (p - 1) / d;
      s -= t * t + t + t + 1;
    }
    y[i]! += s * a;
    p += d;
    if (p >= 1) p -= 1;
  }
}

/** A filter that opens with the attack and closes slowly: how a horn speaks. */
export function speak(x: Wave, from: number, to: number, open: number, close: number, q = 0.8): Wave {
  let low = 0;
  let band = 0;
  const k = 1 / q;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    const f = from + (to - from) * (1 - Math.exp(-t / open)) * Math.exp(-t / close);
    const g = Math.tan((Math.PI * Math.min(f, 9000)) / SR);
    const a1 = 1 / (1 + g * (g + k));
    const v1 = a1 * (band + g * (x[i]! - low));
    const v2 = low + g * v1;
    band = 2 * v1 - band;
    low = 2 * v2 - low;
    x[i] = v2;
  }
  return x;
}

/** The brass section: one short chord, with a fall at the end. */
export function brass(notes: readonly number[], dur: number, v = 0.8, { fall = true } = {}): Wave {
  const r = rng(notes[0]! * 71 + notes.length);
  const y = secs(dur + 0.12);
  const end = fall ? Math.round(0.11 * SR) : 0;
  for (const m of notes) for (const detune of [-6, 5]) saw(y, hz(m) * 2 ** (detune / 1200), 0.3, r, -70, end);
  speak(y, 320, 1300 + 3300 * v, 0.022, 0.55 + dur, 0.9);
  filt(y, "pk", 1150, 1.1, 5);
  filt(y, "pk", 2300, 1.4, 3);
  filt(y, "hp", 150);
  filt(y, "lp", 5600);
  shape(y, (t) => (1 - Math.exp(-t / 0.012)) * (t > dur ? Math.exp(-(t - dur) / 0.03) : 0.82 + 0.18 * Math.exp(-t / 0.09)));
  return fadeEnd(level(drive(level(y, 0.9), 1.3), 0.85), 0.02);
}

/** Baritone sax: rough, with a growl. */
export function bari(m: number, dur: number, v = 0.7): Wave {
  const r = rng(m * 19 + Math.round(dur * 50));
  const y = secs(dur + 0.09);
  saw(y, hz(m), 0.6, r, -55);
  saw(y, hz(m) * 1.003, 0.35, r, -40);
  speak(y, 260, 900 + 2300 * v, 0.03, 1.2 + dur, 0.8);
  filt(y, "pk", 470, 1.5, 6);
  filt(y, "pk", 1180, 1.8, 5);
  filt(y, "pk", 2400, 2, 3);
  filt(y, "hp", 70);
  filt(y, "lp", 4200);
  shape(y, (t) => (1 - Math.exp(-t / 0.016)) * (t > dur ? Math.exp(-(t - dur) / 0.022) : 1) * (1 + 0.16 * v * Math.sin(TAU * 27 * t)));
  add(level(y, 0.85), filt(noise(dur + 0.09, r), "bp", 1900, 0.6), 0.03);
  return fadeEnd(level(drive(y, 1.4), 0.85), 0.015);
}

// ---------- Drums ----------

/** A ride cymbal: about a hundred tones, each dying at its own pace, and the tip of the stick. */
export function ride(v = 0.6, bell = false, len = 1.9): Wave {
  const r = rng(bell ? 404 : 303);
  const y = secs(len);
  const K = 104;
  for (let k = 0; k < K; k++) {
    const u = (k + 0.5 + r() * 0.45) / K;
    const f = 380 * (13500 / 380) ** (u ** 0.8);
    const a = (0.55 + 0.45 * Math.abs(r())) * (bump(f, 4300, 1.05) + 0.2 * bump(f, 820, 0.7) + (bell ? 0.9 * bump(f, 1150, 0.35) : 0));
    ping(y, f, a, (f < 1800 ? 0.62 : 0.62 * (1800 / f) ** 0.75) * (0.7 + 0.3 * Math.abs(r())), r() * 3, f < 2600 ? 0.012 : 0.0006);
  }
  level(y, 0.6);
  const tip = shape(noise(0.4, r), (t) => 0.9 * Math.exp(-t / 0.0022) + 0.16 * Math.exp(-t / 0.13));
  add(y, filt(tip, "hp", 5200), 0.6);
  filt(y, "hp", bell ? 420 : 520);
  filt(y, "lp", 11500);
  return fadeEnd(level(y, 0.8 * v), 0.3);
}

export function hat(v = 0.5, open = false): Wave {
  const r = rng(open ? 77 : 78);
  const s = open ? 0.42 : 0.11;
  const y = secs(s);
  const x = noise(s, r);
  for (const f of [3170, 4230, 5340, 6420, 7790, 9130, 10450]) ping(y, f * (1 + 0.01 * r()), 0.4, open ? 0.12 : 0.016, r() * 3, 0.0004);
  add(y, filt(dying(x, open ? 0.11 : 0.018), "hp", 6800), 0.9);
  filt(y, "hp", 5200);
  filt(y, "lp", 12500);
  return fadeEnd(level(y, 0.8 * v), 0.01);
}

/** A brush, touching the snare. */
export function brush(v = 0.6): Wave {
  const y = shape(noise(0.26, rng(12)), (t) => (1 - Math.exp(-t / 0.0022)) * (0.8 * Math.exp(-t / 0.032) + 0.2 * Math.exp(-t / 0.085)));
  filt(y, "hp", 850);
  filt(y, "pk", 3400, 0.8, 5);
  filt(y, "lp", 7600);
  level(y, 0.7);
  ping(y, 192, 0.16, 0.05, 0, 0.001);
  ping(y, 331, 0.07, 0.03, 0, 0.001);
  return fadeEnd(level(y, 0.8 * v), 0.03);
}

/** A brush going round on the skin: a rustle that swells on every beat (`beat` seconds each, four of them). */
export function swirl(beat: number): Wave {
  const n = Math.round(beat * 4 * SR);
  const y = noise(beat * 4 + 0.3, rng(21));
  filt(y, "hp", 1500);
  filt(y, "pk", 3000, 0.7, 4);
  filt(y, "lp", 6200);
  const out = new Float32Array(n) as Wave;
  const x = Math.round(0.3 * SR);
  for (let i = 0; i < n; i++) out[i] = i < x ? y[i]! * Math.sqrt(i / x) + y[n + i]! * Math.sqrt(1 - i / x) : y[i]!;
  shape(out, (t) => 0.24 + 0.76 * Math.sin(Math.PI * ((t / beat) % 1)) ** 1.6 * (Math.floor(t / beat) % 2 ? 0.8 : 1));
  return level(out, 0.6);
}

export function kick(v = 0.7, fat = false): Wave {
  const y = secs(fat ? 0.42 : 0.3);
  const top = fat ? 132 : 98;
  const low = fat ? 47 : 52;
  let p = 0;
  for (let i = 0; i < y.length; i++) {
    const t = i / SR;
    p += (TAU * (low + (top - low) * Math.exp(-t / (fat ? 0.032 : 0.024)))) / SR;
    y[i] = Math.sin(p) * (1 - Math.exp(-t / 0.0012)) * Math.exp(-t / (fat ? 0.13 : 0.075));
  }
  add(y, filt(dying(noise(0.012, rng(6)), 0.0025), "lp", fat ? 3200 : 1500), fat ? 0.5 : 0.25);
  if (fat) drive(y, 2.2);
  return fadeEnd(level(y, 0.9 * v), 0.04);
}

/** A snare from an old record; `ghost` is the one you feel more than hear. */
export function snare(v = 0.7, ghost = false): Wave {
  const s = ghost ? 0.12 : 0.34;
  const y = secs(s);
  ping(y, 184, 0.34, ghost ? 0.02 : 0.05, 0, 0.0007);
  ping(y, 331, 0.3, ghost ? 0.02 : 0.045, 0.4, 0.0007);
  ping(y, 566, 0.16, 0.02, 0.8, 0.0005);
  const x = shape(noise(s, rng(ghost ? 9 : 8)), (t) => (1 - Math.exp(-t / 0.0008)) * (0.75 * Math.exp(-t / (ghost ? 0.02 : 0.05)) + 0.25 * Math.exp(-t / (ghost ? 0.03 : 0.12))));
  filt(x, "hp", 900);
  filt(x, "pk", 2600, 0.8, 4);
  filt(x, "lp", 7800);
  add(y, x, 1.05);
  drive(level(y, 0.9), ghost ? 1.2 : 2);
  // Half the samples, and fewer steps between them
  for (let i = 1; i < y.length; i += 2) y[i] = y[i - 1]!;
  for (let i = 0; i < y.length; i++) y[i] = Math.round(y[i]! * 700) / 700;
  filt(y, "lp", 8200);
  return fadeEnd(level(y, 0.85 * v), 0.03);
}

export function bongo(high = true, v = 0.6): Wave {
  const y = secs(0.3);
  const f = high ? 392 : 262;
  let p = 0;
  for (let i = 0; i < y.length; i++) {
    const t = i / SR;
    p += (TAU * f * (1 + 0.16 * Math.exp(-t / 0.012))) / SR;
    y[i] = Math.sin(p) * (1 - Math.exp(-t / 0.0006)) * Math.exp(-t / (high ? 0.055 : 0.08));
  }
  ping(y, f * 1.59, 0.3, 0.03, 0.3, 0.0005);
  ping(y, f * 2.14, 0.18, 0.02, 0.6, 0.0005);
  add(y, filt(dying(noise(0.02, rng(high ? 61 : 62)), 0.0028), "bp", 2700, 0.8), 0.9);
  return fadeEnd(level(y, 0.85 * v), 0.03);
}

/** The scratches of an old record, going round. */
export function vinyl(len = 7.2): Wave {
  const r = rng(2002);
  const y = noise(len, r);
  filt(y, "hp", 900);
  filt(y, "lp", 6500);
  level(y, 0.045);
  for (let d = 0; d < len * 13; d++) {
    const at = Math.floor((r() * 0.5 + 0.5) * (y.length - 600));
    const a = 0.04 + 0.4 * Math.abs(r()) ** 6;
    const k = 5 + 16 * Math.abs(r());
    for (let i = 0; i < 160; i++) y[at + i]! += a * (i % 2 ? -0.6 : 1) * Math.exp(-i / k);
  }
  return loopEnds(filt(y, "lp", 5200), 0.4);
}

/**
 * The echo of a small room, left and right: a few reflections and a tail that darkens. `rate` is that of the sound card:
 * unlike notes, an echo has to be computed exactly at it.
 */
export function room(rate = SR, len = 1.7, t60 = 1.25): [Wave, Wave] {
  const side = (seed: number): Wave => {
    const r = rng(seed);
    const y = new Float32Array(Math.round(len * rate)) as Wave;
    let lp = 0;
    for (let i = 0; i < y.length; i++) {
      const t = i / rate;
      lp += (r() - lp) * clamp(0.62 * Math.exp(-t / 0.5), 0.06, 1);
      y[i] = t < 0.012 ? 0 : lp * Math.exp((-6.9 * t) / t60) * Math.min(1, (t - 0.012) / 0.03);
    }
    for (let k = 0; k < 9; k++) y[Math.round((0.009 + 0.0062 * k + 0.002 * r()) * rate)]! += (0.75 - k * 0.07) * (k % 2 ? -1 : 1);
    let e = 0;
    for (const s of y) e += s * s;
    const g = 1 / Math.sqrt(e);
    for (let i = 0; i < y.length; i++) y[i]! *= g;
    return y;
  };
  return [side(31), side(37)];
}
