// "Ediție de seară": the music of the game, written down as notes. One tune, on the scale of the lăutari (C minor with the
// fourth raised: C D Eb F# G A Bb), slow in the menu and as a chase in the city, over jazz chords, with layers that come in
// according to what happens (band.ts plays them).
// Time is in beats, four to a bar. A note is "C2:1.5@.7": C2, a beat and a half long, at strength 0.7; "r:1" is a rest.
// The way of writing and playing it comes from Dragon Arena (src/music/tune.js); the tune is this game's own.

export type Instrument =
  | "bass"
  | "rhodes"
  | "vibes"
  | "tambal"
  | "trumpet"
  | "bari"
  | "brass"
  | "brush"
  | "swirl"
  | "hat"
  | "kick"
  | "snare"
  | "ghost"
  | "ride"
  | "bongohi"
  | "bongolo"
  | "vinyl";

export type Layer = "low" | "keys" | "drums" | "theme" | "calm" | "street" | "fight" | "boss";

export interface Note {
  layer: Layer;
  inst: Instrument;
  /** Which notes, as MIDI numbers; none for the drums. */
  pitch: readonly number[];
  /** Seconds from the start of the part, how long, how hard (0 to 1). */
  at: number;
  sec: number;
  vel: number;
  /** Played only every other time round: 0 the first, 1 the second. */
  turn?: 0 | 1;
}

/** An instrument at the mixing desk: volume, left or right, how much of it goes into the room. */
export type Channel = readonly [gain: number, pan: number, send: number];

export interface Part {
  bpm: number;
  /** Seconds. */
  length: number;
  notes: Note[];
  mix: Partial<Record<Instrument, Channel>>;
}

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midi(name: string): number {
  const m = /^([A-G])(b|#)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`not a note: ${name}`);
  return 12 * (Number(m[3]) + 1) + STEP[m[1]!]! + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

const chordOf = (text: string): number[] => text.trim().split(/\s+/).map(midi);
const bars = (a: number, b: number, step = 1): number[] => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);

/** The second half of every beat comes late: that is swing. */
const swung = (t: number, swing: number): number => {
  const beat = Math.floor(t + 1e-9);
  const x = t - beat;
  return beat + (x < 0.5 ? (x * swing) / 0.5 : swing + ((x - 0.5) * (1 - swing)) / 0.5);
};

interface Written {
  layer: Layer;
  inst: Instrument;
  t: number;
  beats: number;
  vel: number;
  pitch: readonly number[];
  straight: boolean;
  turn?: 0 | 1;
}

class Score {
  private readonly written: Written[] = [];
  private straight = false;
  private turn: 0 | 1 | undefined;

  constructor(
    private readonly bpm: number,
    private readonly bars: number,
    private readonly swing: number,
  ) {}

  /** From here on: no swing. */
  even(on = true): this {
    this.straight = on;
    return this;
  }

  /** From here on: only every other time round. */
  only(turn: 0 | 1 | undefined): this {
    this.turn = turn;
    return this;
  }

  put(layer: Layer, inst: Instrument, t: number, beats: number, vel: number, pitch: readonly number[] = []): this {
    this.written.push({ layer, inst, t, beats, vel, pitch, straight: this.straight, turn: this.turn });
    return this;
  }

  /** A melody, from bar `bar` (the first is 1), `up` semitones higher. The bar lines have to be where they belong. */
  line(layer: Layer, inst: Instrument, bar: number, text: string, vel = 0.7, up = 0): this {
    let t = 0;
    for (const word of text.trim().split(/\s+/)) {
      if (word === "|") {
        if (Math.abs(t / 4 - Math.round(t / 4)) > 1e-6) throw new Error(`bar ${bar + Math.floor(t / 4)} of ${inst} does not add up: ${text}`);
        continue;
      }
      const m = /^(r|[A-G][b#]?-?\d):([\d.]+)(?:@([\d.]+))?$/.exec(word);
      if (!m) throw new Error(`cannot read ${word}`);
      if (m[1] !== "r") this.put(layer, inst, (bar - 1) * 4 + t, Number(m[2]), Number(m[3] ?? vel), [midi(m[1]!) + up]);
      t += Number(m[2]);
    }
    if (Math.abs(t / 4 - Math.round(t / 4)) > 1e-6) throw new Error(`the last bar of ${inst} from ${bar} does not add up: ${text}`);
    return this;
  }

  chord(layer: Layer, inst: Instrument, bar: number, beat: number, text: string, beats: number, vel: number): this {
    return this.put(layer, inst, (bar - 1) * 4 + beat, beats, vel, chordOf(text));
  }

  /** The same strokes in every bar of the list: [beat, how hard]. */
  drum(layer: Layer, inst: Instrument, inBars: readonly number[], strokes: readonly (readonly [number, number])[]): this {
    for (const b of inBars) for (const [t, v] of strokes) this.put(layer, inst, (b - 1) * 4 + t, 0.25, v);
    return this;
  }

  /** Two hammers taking turns on two notes, swelling and dying away. */
  tremolo(layer: Layer, bar: number, beat: number, beats: number, text: string, vel: number, perBeat = 8): this {
    const pair = chordOf(text);
    const n = Math.round(beats * perBeat);
    for (let i = 0; i < n; i++) this.put(layer, "tambal", (bar - 1) * 4 + beat + i / perBeat, 1 / perBeat, vel * (0.45 + 0.55 * Math.sin((Math.PI * (i + 0.5)) / n)), [pair[i % pair.length]!]);
    return this;
  }

  /** In seconds, with the swing, and with the small errors that people make. */
  build(mix: Part["mix"]): Part {
    let s = 7;
    const r = (): number => {
      s = (s * 16807) % 2147483647;
      return s / 1073741823.5 - 1;
    };
    const late: Partial<Record<Instrument, number>> = { snare: 0.009, ghost: 0.009, brush: 0.006, bass: -0.004, trumpet: 0.012, vibes: 0.006, tambal: 0.004 };
    const beat = 60 / this.bpm;
    const notes = this.written.map(({ t, beats, straight, inst, layer, pitch, vel, turn }): Note => {
      const when = (x: number): number => (straight ? x : swung(x, this.swing));
      return {
        layer,
        inst,
        pitch,
        at: Math.max(0, when(t) * beat + (late[inst] ?? 0) + r() * (inst === "kick" ? 0.002 : 0.006)),
        sec: Math.max(0.05, (when(t + beats) - when(t)) * beat),
        vel: Math.min(1, vel * (1 + 0.07 * r())),
        ...(turn === undefined ? {} : { turn }),
      };
    });
    return { bpm: this.bpm, length: this.bars * 4 * beat, notes: notes.sort((a, b) => a.at - b.at), mix };
  }
}

// ---------- The menu: a romance, after closing time ----------

export function menu(): Part {
  const p = new Score(84, 16, 0.62);
  p.line("low", "bass", 1, "C2:2 G1:2 | F#2:2 D2:1 A1:1 | G1:2 D2:1.5 F2:.5 | C2:2 G1:1 E2:1 | F2:2 C2:2 | Bb1:2 D2:1 F2:1 | Eb2:2 Bb1:2 | D2:2 G1:1 B1:1", 0.62);
  p.line("low", "bass", 9, "C2:2 Eb2:2 | D2:2 A1:1 F#2:1 | G2:2 D2:1 Bb1:1 | C2:2 A1:2 | Ab1:2 Eb2:2 | D2:2 A1:1 D2:1 | C2:2 Ab1:2 | D2:1.5 A1:.5 G1:2", 0.62);

  // Where the tune holds a note, the piano stays out of its way: never a semitone under it
  const C: (string | readonly [string, string])[] = [
    "Eb3 G3 A3 D4", "F#3 A3 C4 Eb4", "F3 A3 Bb3 D4", "E3 G3 Bb3 C#4", "Eb3 Ab3 C4 F4", "Ab3 C4 D4 F4", "G3 Bb3 D4 F4", ["F#3 A3 C4 Eb4", "F3 B3 Eb4"],
    "Eb3 G3 A3 C4", "F#3 A3 C4 Eb4", "F3 A3 Bb3 D4", ["Eb3 G3 A3 C4", "Eb3 G3 A3"], "F3 C4 Eb4", "F#3 A3 C4", ["Eb3 G3 A3 C4", "F#3 Bb3 C4"], ["F#3 A3 C4", "F3 Ab3 B3"],
  ];
  C.forEach((c, i) => {
    if (typeof c !== "string") {
      p.chord("keys", "rhodes", i + 1, 0, c[0], 1.9, 0.42).chord("keys", "rhodes", i + 1, 2, c[1], 1.9, 0.38);
      return;
    }
    const pattern = [[[0, 3.7, 0.44]], [[0, 1.6, 0.42], [2.5, 1.4, 0.32]], [[0, 3.7, 0.44]], [[1, 2.8, 0.36]]] as const;
    for (const [t, d, v] of pattern[i % 4]!) p.chord("keys", "rhodes", i + 1, t, c, d, v);
  });

  p.line("theme", "trumpet", 1, "G4:1.5 F#4:.5 G4:.5 A4:1 F#4:.5 | Eb4:2.5 D4:.5 r:1 | Bb4:1.5 A4:.5 Bb4:.5 C5:1 A4:.5 | G4:2 r:.5 E4:.5 G4:.5 Bb4:.5", 0.6);
  p.line("theme", "trumpet", 5, "Ab4:1.5 G4:.5 C5:1 Eb5:1 | D5:1.5 C5:.5 Bb4:1 Ab4:1 | G4:3 r:1 | F#4:1 A4:.5 C5:.5 B4:1 G4:.5 F4:.5", 0.6);
  p.line("theme", "vibes", 9, "r:1 G5:.5 F#5:.5 Eb5:1 D5:1 | r:.5 C5:.5 D5:.5 Eb5:.5 F#5:1 A5:1 | Bb5:1.5 A5:.5 G5:1 D5:1 | Eb5:1 D5:.5 C5:.5 A4:2", 0.55);
  p.line("theme", "trumpet", 13, "C5:1.5 Bb4:.5 Ab4:1 G4:1 | A4:1.5 G4:.5 F#4:1 D4:1 | Eb4:1 G4:1 F#4:1 Eb4:1 | D4:3 r:1", 0.58);
  // What the țambal has to say between the phrases
  p.line("keys", "vibes", 2, "r:3 A5:.5 C6:.5", 0.26).line("keys", "vibes", 7, "r:1 Bb5:.5 G5:.5 F5:.5 D5:.5 Bb4:1", 0.34);
  p.even();
  p.tremolo("keys", 2, 2.5, 1.5, "D5 A5", 0.3).tremolo("keys", 4, 1.8, 1.2, "G4 E5", 0.24).tremolo("keys", 7, 2, 2, "Bb4 G5", 0.28);
  p.tremolo("keys", 9, 0, 2, "Eb4 C5", 0.26).tremolo("keys", 11, 0, 3, "Bb4 D5", 0.28).tremolo("keys", 13, 2, 2, "Ab4 Eb5", 0.26).tremolo("keys", 16, 0, 1.8, "F#4 C5", 0.3).tremolo("keys", 16, 2, 1.8, "F4 B4", 0.32);
  p.even(false);

  const all = bars(1, 16);
  p.drum("drums", "swirl", all, [[0, 0.5]]).drum("drums", "brush", all, [[1, 0.5], [3, 0.55], [1.5, 0.2], [3.5, 0.24], [2, 0.16]]);
  p.drum("drums", "hat", all, [[1, 0.2], [3, 0.22]]).drum("drums", "kick", all, [[0, 0.32], [2, 0.24]]).drum("drums", "ride", [8, 16], [[3, 0.3]]);
  return p.build({
    bass: [0.56, 0, 0.1], rhodes: [0.2, -0.18, 0.26], vibes: [0.28, 0.32, 0.42], tambal: [0.24, -0.4, 0.4], trumpet: [0.27, 0.12, 0.55], swirl: [0.17, 0.25, 0.12],
    brush: [0.42, 0.15, 0.2], hat: [0.2, 0.3, 0.1], kick: [0.45, 0, 0.08], ride: [0.3, 0.35, 0.3], vinyl: [0.42, 0, 0],
  });
}

// ---------- The run: a chase through București ----------

/** Rootless chords for the 32 bars: the tune, the bridge, the tune again, and the țambal's turn. */
const TUNE: readonly (string | readonly [string, string])[] = [
  "Eb3 G3 A3 D4", "F#3 A3 C4 Eb4", "F3 A3 Bb3 D4", "Eb3 G3 A3 D4", "G3 Bb3 C4 D4", "F#3 A3 C4 D4", ["F#3 A3 C4 Eb4", "F3 B3 Eb4"], ["Eb3 G3 A3 D4", "F3 B3 Eb4 Ab4"],
];
const BRIDGE: typeof TUNE = ["F#3 A3 C4 D4", "G3 Bb3 C4 Eb4", "F#3 A3 C4 D4", "F3 A3 Bb3 D4", "Eb3 G3 A3 D4", "G3 Bb3 C4 D4", "F#3 Bb3 C4 D4", "F3 B3 Eb4 G4"];
const SOLO: typeof TUNE = ["Eb3 G3 A3 D4", "Eb3 G3 A3 D4", "F3 Ab3 C4 D4", "F3 Ab3 C4 D4", "F#3 A3 C4 Eb4", "F#3 A3 C4 Eb4", "F3 G3 B3 Eb4", "F3 B3 Eb4 Ab4"];

export function run(): Part {
  const p = new Score(134, 32, 0.64);
  const all = bars(1, 32);
  const changes = [...TUNE, ...BRIDGE, ...TUNE, ...SOLO];

  // --- calm: a double bass that keeps walking, and brushes ---
  p.line("calm", "bass", 1, "C2:1 Eb2:1 G2:1 A2:1 | F#2:1 A2:1 D2:1 F#2:1 | G2:1 D2:1 Bb1:1 B1:1 | C2:1 G1:1 A1:1 D2:1 | Eb2:1 G2:1 Bb2:1 G2:1 | F#2:1 D2:1 A1:1 C2:1 | D2:1 A1:1 G1:1 B1:1 | C2:1 Eb2:1 D2:1 G1:1", 0.62);
  p.line("calm", "bass", 9, "D2:1 A1:1 D2:1 F#2:1 | Eb2:1 Bb1:1 Eb2:1 G2:1 | D2:1 F#2:1 A2:1 F#2:1 | G2:1 F2:1 D2:1 Bb1:1 | C2:1 Eb2:1 G2:1 A2:1 | Bb2:1 G2:1 Eb2:1 G2:1 | Ab2:1 F#2:1 Eb2:1 C2:1 | G1:1 B1:1 D2:1 F2:1", 0.62);
  p.line("calm", "bass", 17, "C2:1 D2:1 Eb2:1 E2:1 | F#2:1 D2:1 A2:1 F#2:1 | G2:1 A2:1 Bb2:1 B2:1 | C3:1 A2:1 G2:1 Eb2:1 | Eb2:1 D2:1 Bb1:1 C#2:1 | D2:1 F#2:1 A2:1 C3:1 | A2:1 F#2:1 G2:1 F2:1 | Eb2:1 C2:1 D2:1 G1:1", 0.62);
  p.line("calm", "bass", 25, "C2:1 G1:1 C2:1 Eb2:1 | G2:1 Eb2:1 C2:1 E2:1 | F2:1 C2:1 F2:1 Ab2:1 | C3:1 Ab2:1 F2:1 Eb2:1 | D2:1 A1:1 D2:1 F#2:1 | A2:1 F#2:1 Eb2:1 D2:1 | G1:1 D2:1 G2:1 F2:1 | Eb2:1 D2:1 B1:1 G1:1", 0.62);
  p.drum("calm", "brush", all, [[0, 0.2], [1, 0.42], [1.5, 0.18], [2, 0.18], [3, 0.44], [3.5, 0.2]]).drum("calm", "hat", all, [[1, 0.18], [3, 0.2]]);

  // --- street: the țambal keeps the time the way it does behind a fiddle, the piano drops chords, the ride cymbal starts ---
  changes.forEach((c, i) => {
    const [a, b] = typeof c === "string" ? [c, c] : c;
    const top = (x: string): string => x.split(" ").slice(-3).join(" ");
    for (const [t, v] of [[0.5, 0.3], [1.5, 0.42], [2.5, 0.3], [3.5, 0.44]] as const) p.chord("street", "tambal", i + 1, t, top(t < 2 ? a : b), 0.4, v);
    const comp = [[[0, 0.5, 0.5], [2.5, 0.5, 0.5]], [[1.5, 0.4, 0.5], [3.5, 0.9, 0.55]], [[1.5, 0.5, 0.5]], [[0.5, 0.5, 0.5], [2.5, 0.7, 0.54]]] as const;
    if (i < 24) for (const [t, d, v] of comp[i % 4]!) p.chord("street", "rhodes", i + 1, t, t < 2 ? a : b, d, v);
  });
  p.drum("street", "ride", all, [[0, 0.46], [1, 0.6], [1.5, 0.32], [2, 0.46], [3, 0.62], [3.5, 0.36]]);
  p.drum("street", "kick", bars(1, 32, 2), [[0, 0.32], [1.5, 0.4]]).drum("street", "kick", bars(2, 32, 2), [[0, 0.28], [3.5, 0.44]]);

  // --- fight: the tune, the horns and the rest of the drums ---
  for (const o of bars(0, 28, 4)) {
    p.drum("fight", "ghost", [1 + o], [[1.5, 0.4], [3.5, 0.34]]).drum("fight", "ghost", [2 + o], [[0.5, 0.34], [2.5, 0.5]]).drum("fight", "ghost", [3 + o], [[1.5, 0.42], [2.5, 0.34]]);
    p.drum("fight", "snare", [4 + o], [[2, 0.26], [2.5, 0.34], [3, 0.4], [3.5, 0.52]]).drum("fight", "kick", [2 + o, 4 + o], [[1.5, 0.5], [2.5, 0.42]]);
  }
  const tune = "r:.5 G4:.5 F#4:.5 G4:.5 A4:.5 r:.5 G4:.5 F#4:.5 | Eb4:1.5 D4:.5 r:2 | r:.5 Bb4:.5 A4:.5 Bb4:.5 C5:.5 r:.5 Bb4:.5 A4:.5 | F#4:1.5 G4:.5 r:2 | C5:.5 Bb4:.5 A4:.5 G4:.5 F#4:.5 G4:.5 Bb4:1 | A4:.5 F#4:.5 D4:1 r:2 | Eb4:.5 F#4:.5 G4:.5 A4:.5 G4:.5 F4:.5 Eb4:.5 D4:.5 | C4:1.5 r:2.5";
  p.line("fight", "trumpet", 1, tune, 0.72).line("fight", "vibes", 1, tune, 0.46);
  // The horns answer, never on the first beat
  for (const [b, t, c, d, v] of [
    [2, 2.5, "F#3 C4 Eb4 A4", 0.3, 0.66], [2, 3.5, "F#3 C4 Eb4 A4", 0.4, 0.72], [4, 2.5, "Eb3 A3 D4 G4", 0.3, 0.68], [4, 3.5, "G3 C4 D4 G4", 0.45, 0.76], [6, 2.5, "F#3 C4 D4 A4", 0.3, 0.7], [6, 3.5, "F#3 C4 Eb4 A4", 0.5, 0.78],
    [8, 1.5, "Eb3 A3 D4 G4", 0.3, 0.72], [8, 2.5, "F3 B3 Eb4 G4", 0.3, 0.76], [8, 3.5, "F3 B3 Eb4 Ab4", 0.5, 0.84],
  ] as const) p.chord("fight", "brass", b, t, c, d, v);
  // The bridge leans on D, where the same scale sounds like the edge of the Balkans
  p.line("fight", "bari", 9, "D3:.5 r:.5 D3:.5 Eb3:.5 F#3:.5 r:.5 Eb3:.5 D3:.5 | r:.5 G3:.5 r:.5 F#3:.5 Eb3:.5 D3:.5 r:1 | D3:.5 r:.5 D3:.5 Eb3:.5 F#3:.5 r:.5 A3:.5 F#3:.5 | G3:1.5 r:2.5", 0.7);
  p.line("fight", "bari", 13, "C3:.5 r:.5 C3:.5 D3:.5 Eb3:.5 r:.5 D3:.5 C3:.5 | r:.5 Bb3:.5 r:.5 A3:.5 G3:.5 F3:.5 r:1 | Ab3:.5 r:.5 F#3:.5 r:.5 Eb3:.5 r:.5 C3:.5 r:.5 | D3:.5 F3:.5 G3:.5 B3:.5 r:2", 0.7);
  for (const [b, t, c, d, v] of [
    [10, 3, "G3 C4 Eb4 Bb4", 0.4, 0.74], [12, 1.5, "F3 Bb3 D4 A4", 0.3, 0.7], [12, 2.5, "F3 Bb3 D4 A4", 0.3, 0.72], [12, 3.5, "G3 Bb3 D4 Bb4", 0.6, 0.8], [14, 3, "G3 C4 D4 Bb4", 0.4, 0.76],
    [16, 2, "F3 B3 Eb4 G4", 0.26, 0.68], [16, 2.5, "G3 B3 F4 Ab4", 0.26, 0.74], [16, 3, "B3 Eb4 F4 B4", 0.26, 0.8], [16, 3.5, "B3 F4 Ab4 D5", 0.4, 0.88],
  ] as const) p.chord("fight", "brass", b, t, c, d, v);
  // Second time: the vibes and the țambal have the tune, the trumpet floats above it
  p.only(0).line("fight", "trumpet", 17, "r:4 | r:2 D5:1.5 C5:.5 | Bb4:3 r:1 | r:2 A4:1 G4:1 | Bb4:2.5 r:.5 D5:1 | C5:1.5 A4:.5 F#4:2 | Eb5:1 D5:.5 C5:.5 B4:1 G4:1 | C5:2 r:2", 0.7);
  p.only(1).line("fight", "trumpet", 17, "G5:3 r:1 | F#5:1.5 Eb5:.5 D5:2 | r:2 Bb4:1 D5:1 | C5:3 r:1 | r:1 G5:1 F5:1 D5:1 | C5:1 D5:.5 Eb5:.5 F#5:2 | A5:1.5 G5:.5 F5:.5 D5:.5 B4:1 | C5:2 r:2", 0.66).only(undefined);
  p.line("fight", "vibes", 17, tune, 0.6).line("fight", "tambal", 17, tune, 0.5, 12);
  for (const [b, t, c, d, v] of [
    [18, 1.5, "F#3 C4 Eb4 A4", 0.3, 0.68], [20, 1.5, "Eb3 A3 D4 G4", 0.3, 0.7], [20, 2.5, "Eb3 A3 D4 G4", 0.3, 0.72], [22, 2.5, "F#3 C4 D4 A4", 0.3, 0.72], [22, 3.5, "F#3 C4 Eb4 A4", 0.5, 0.78], [24, 2.5, "F3 B3 Eb4 G4", 0.3, 0.76], [24, 3.5, "F3 B3 Eb4 Ab4", 0.45, 0.84],
  ] as const) p.chord("fight", "brass", b, t, c, d, v);
  // Everybody stops, and the țambal runs
  [25, 27, 29, 31].forEach((b, i) => {
    const c = ["Eb3 A3 D4 G4", "F3 Ab3 D4 G4", "F#3 C4 Eb4 A4", "F3 B3 Eb4 G4"][i]!;
    p.chord("fight", "brass", b, 0, c, 0.3, 0.8).chord("fight", "brass", b, 1.5, c, 0.34, 0.76);
  });
  p.even().only(0);
  p.line("fight", "tambal", 25, "r:2 C5:.25 D5:.25 Eb5:.25 F#5:.25 G5:.25 F#5:.25 Eb5:.25 D5:.25 | C5:.5 G4:.5 A4:.25 Bb4:.25 C5:.25 D5:.25 Eb5:.5 D5:.5 C5:1", 0.72);
  p.line("fight", "tambal", 27, "r:2 F5:.25 G5:.25 Ab5:.25 G5:.25 F5:.25 Eb5:.25 D5:.25 C5:.25 | B4:.25 C5:.25 D5:.25 Eb5:.25 F5:.5 D5:.5 C5:.5 Ab4:.5 F4:1", 0.72);
  p.line("fight", "tambal", 29, "r:2 D5:.25 Eb5:.25 F#5:.25 G5:.25 A5:.25 G5:.25 F#5:.25 Eb5:.25 | D5:.5 C5:.5 A4:.25 Bb4:.25 C5:.25 A4:.25 F#4:.5 A4:.5 D5:1", 0.74);
  p.line("fight", "tambal", 31, "r:2 B4:.25 C5:.25 D5:.25 Eb5:.25 F5:.25 G5:.25 Ab5:.25 B5:.25 | G5:1 F5:.5 Eb5:.5 D5:.5 B4:.5 G4:1", 0.78);
  p.only(1);
  p.line("fight", "tambal", 25, "r:2 G5:.25 F#5:.25 Eb5:.25 D5:.25 C5:.25 D5:.25 Eb5:.25 C5:.25 | A4:.25 C5:.25 Eb5:.25 G5:.25 A5:.5 G5:.5 F#5:.25 Eb5:.25 D5:.5 C5:1", 0.72);
  p.line("fight", "tambal", 27, "r:2 C5:.25 F5:.25 Ab5:.25 C6:.25 B5:.25 Ab5:.25 F5:.25 D5:.25 | C5:.5 F5:.5 Eb5:.25 D5:.25 C5:.25 B4:.25 C5:1 Ab4:1", 0.72);
  p.line("fight", "tambal", 29, "r:2 A5:.25 F#5:.25 Eb5:.25 D5:.25 C5:.25 Eb5:.25 F#5:.25 A5:.25 | Bb5:.5 A5:.5 G5:.25 F#5:.25 Eb5:.25 D5:.25 C5:.5 A4:.5 D5:1", 0.74);
  p.line("fight", "tambal", 31, "r:2 G4:.25 B4:.25 D5:.25 F5:.25 G5:.25 B5:.25 Ab5:.25 G5:.25 | F5:.25 Eb5:.25 D5:.25 B4:.25 C5:.25 D5:.25 Eb5:.25 F5:.25 G5:2", 0.78);
  p.only(undefined).drum("fight", "snare", [32], [2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75].map((t) => [t, 0.2 + (t - 2) * 0.2] as const));
  p.even(false);

  // --- boss: the same tune as a sârbă, twice as fast, no swing ---
  p.even();
  const roots = ["C2 G1", "C2 G1", "D2 A1", "D2 A1", "G1 D2", "G1 D2", "C2 G1", "D2 G1", "C2 G1", "C2 G1", "F2 C2", "F2 C2", "D2 A1", "D2 A1", "G1 D2", "G1 B1"];
  const pads = ["Eb4 G4 C5", "Eb4 G4 C5", "F#4 A4 C5", "F#4 A4 C5", "G4 Bb4 D5", "G4 Bb4 D5", "Eb4 G4 C5", ["F#4 A4 C5", "F4 G4 B4"], "Eb4 G4 C5", "Eb4 G4 C5", "F4 Ab4 C5", "F4 Ab4 C5", "F#4 A4 Eb5", "F#4 A4 Eb5", "F4 G4 B4", "F4 Ab4 B4"] as const;
  const stabs = ["Eb3 A3 D4 G4", "Eb3 A3 D4 G4", "F#3 C4 Eb4 A4", "F#3 C4 Eb4 A4", "F3 Bb3 D4 A4", "F3 Bb3 D4 A4", "Eb3 A3 D4 G4", "", "Eb3 A3 D4 G4", "G3 C4 Eb4 Bb4", "F3 Ab3 D4 G4", "Ab3 D4 F4 C5", "F#3 C4 Eb4 A4", "A3 Eb4 F#4 C5", "", ""];
  for (const b of all) {
    const k = (b - 1) % 16;
    const [one, five] = chordOf(roots[k]!) as [number, number];
    const next = chordOf(roots[(k + 1) % 16]!)[0]!;
    // Um-pa, um-pa: the bass on the beat, the țambal between
    const walk = k === 7 ? [one, one, five, five] : [one, five, one, next > one ? next - 1 : next + 1];
    walk.forEach((m, t) => {
      p.put("boss", "bass", (b - 1) * 4 + t, 0.5, 0.72, [m]);
      if (t % 2) p.put("boss", "bass", (b - 1) * 4 + t + 0.5, 0.5, 0.46, [m]);
    });
    const pad = pads[k]!;
    for (const t of [0.5, 1.5, 2.5, 3.5]) p.chord("boss", "tambal", b, t, typeof pad === "string" ? pad : pad[t < 2 ? 0 : 1], 0.3, t % 2 === 1.5 ? 0.6 : 0.5);
    p.put("boss", "bari", (b - 1) * 4, 0.3, 0.7, [one]).put("boss", "bari", (b - 1) * 4 + 0.75, 0.3, 0.64, [one]).put("boss", "bari", (b - 1) * 4 + 1.5, 0.34, 0.7, [one]);
    if (stabs[k]) for (const t of k % 2 ? [2.5, 3, 3.5] : [0, 0.75, 1.5]) p.chord("boss", "brass", b, t, stabs[k]!, 0.22, 0.72);
  }
  p.drum("boss", "kick", all, [[0, 0.52], [1.25, 0.4], [2, 0.5], [2.75, 0.48]]).drum("boss", "ghost", all, [[0.75, 0.34], [1.75, 0.42], [2.25, 0.3], [3.25, 0.46]]).drum("boss", "hat", all, [0.5, 1.5, 2.5, 3.5].map((t) => [t, 0.42] as const));
  p.drum("boss", "snare", all, [[1, 0.44], [3, 0.48]]).drum("boss", "ride", all, bars(0, 3).map((t) => [t, 0.42] as const));
  p.drum("boss", "bongolo", all, [[0, 0.42], [1.5, 0.4], [2, 0.36], [3.5, 0.44]]).drum("boss", "bongohi", all, [[0.5, 0.34], [0.75, 0.42], [1.25, 0.3], [2.5, 0.34], [2.75, 0.42], [3.25, 0.32]]);
  for (const o of [0, 16]) {
    ["F#3 A3 C4 Eb4", "A3 C4 Eb4 F#4", "B3 D4 F4 Ab4", "D4 F4 Ab4 B4"].forEach((c, i) => p.chord("boss", "brass", 8 + o, i, c, 0.4, 0.68 + i * 0.05));
    for (const [b, t0] of [[15, 0], [16, 0]] as const) for (const t of [0, 0.75, 1.5, 2, 2.75, 3.5]) p.chord("boss", "brass", b + o, t0 + t, b === 15 ? "F3 B3 Eb4 G4" : "Ab3 B3 F4 D5", 0.22, 0.66 + t * 0.05);
    p.drum("boss", "snare", [16 + o], bars(0, 15).map((i) => [i / 4, 0.16 + i * 0.03] as const));
    const fast = "r:.25 G4:.25 F#4:.25 G4:.25 A4:.25 r:.25 G4:.25 F#4:.25 Eb4:.75 D4:.25 r:1 | r:.25 G5:.25 F#5:.25 G5:.25 A5:.25 r:.25 G5:.25 F#5:.25 Eb5:.75 D5:.25 r:1 | r:.25 Bb4:.25 A4:.25 Bb4:.25 C5:.25 r:.25 Bb4:.25 A4:.25 F#4:.75 G4:.25 r:1 | r:.25 Bb5:.25 A5:.25 Bb5:.25 C6:.25 r:.25 Bb5:.25 A5:.25 F#5:.75 G5:.25 r:1";
    const down = "D5:.25 C5:.25 Bb4:.25 A4:.25 G4:.25 A4:.25 Bb4:.5 A4:.25 F#4:.25 D4:.5 r:1 | r:.25 D4:.25 G4:.25 A4:.25 Bb4:.25 C5:.25 D5:.5 C5:.25 Bb4:.25 A4:.25 G4:.25 F#4:.5 r:.5 | Eb4:.25 F#4:.25 G4:.25 A4:.25 G4:.25 F#4:.25 Eb4:.25 D4:.25 C4:.75 r:1.25 | r:4";
    p.line("boss", "vibes", 1 + o, `${fast} | ${down}`, 0.62).line("boss", "tambal", 1 + o, `${fast} | ${down}`, 0.72);
    p.line("boss", "trumpet", 9 + o, "r:2 G4:.5 A4:.5 G4:.5 F#4:.5 | Eb5:2 D5:1 C5:1 | r:2 C5:.5 D5:.5 C5:.5 Ab4:.5 | F5:2 Eb5:1 D5:1 | r:1 F#4:.5 A4:.5 C5:.5 Eb5:.5 D5:.5 C5:.5 | A4:1 C5:1 F#5:2", 0.76);
  }
  p.even(false);
  return p.build({
    bass: [0.44, 0, 0.06], brush: [0.19, 0.15, 0.12], hat: [0.2, 0.3, 0.06], ride: [0.3, 0.32, 0.14], kick: [0.48, 0, 0.05], snare: [0.32, 0.08, 0.16], ghost: [0.36, 0.08, 0.12], rhodes: [0.16, -0.22, 0.16],
    tambal: [0.2, -0.38, 0.2], bari: [0.4, -0.12, 0.2], vibes: [0.2, 0.32, 0.3], trumpet: [0.46, 0.12, 0.36], brass: [0.46, 0.08, 0.24], bongohi: [0.22, -0.35, 0.12], bongolo: [0.22, -0.3, 0.12],
  });
}

/** The chord of the band when it has something to say, and its bass. */
export const HIT = { chord: chordOf("Eb3 A3 D4 G4 C5"), bass: midi("C2") };
