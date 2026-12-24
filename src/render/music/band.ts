import { SR, type Wave } from "../sound/dsp";
import type { Player } from "../sound/kitchen";
import type { Workshop } from "../sound/workshop";
import { HIT, menu, run, type Channel, type Instrument, type Layer, type Note, type Part } from "./tune";

// Plays the tune: asks for each different note once, and puts every one of them on the clock of the sound card a little ahead
// of time. The tune is made of layers, heard or not according to what happens in the game. The notes of a silent layer go by
// all the same, so a new layer always comes in right on the beat. From Dragon Arena (src/music/engine.js), with a part that
// can go faster and higher from one stage to the next.

export type PartName = "menu" | "run";
export type Mood = "page" | "lobby" | "menu" | "calm" | "street" | "fight" | "boss";

/** What each mood is made of, and how loud it is. */
export const MOODS: Record<Mood, { part: PartName; layers: readonly Layer[]; loud: number }> = {
  page: { part: "menu", layers: ["low", "keys"], loud: 0.85 },
  lobby: { part: "menu", layers: ["low", "keys", "drums"], loud: 1 },
  menu: { part: "menu", layers: ["low", "keys", "drums", "theme"], loud: 1 },
  calm: { part: "run", layers: ["calm"], loud: 0.75 },
  street: { part: "run", layers: ["calm", "street"], loud: 0.95 },
  fight: { part: "run", layers: ["calm", "street", "fight"], loud: 1.12 },
  boss: { part: "run", layers: ["boss"], loud: 1.12 },
};

/** Alone in the menu, the band may play up; in the city it stays under what happens. */
const PLAYS_UP: Record<PartName, number> = { menu: 1.9, run: 1.1 };
/** The low note that is left when you fall. */
const DOWN = { inst: "bass", pitch: [HIT.bass - 12], sec: 2.2, vel: 0.9 } as const;
/** How far ahead notes are handed to the sound card, in seconds, and how often that is looked after. */
const AHEAD = 0.36;
const ROUND_MS = 90;

type Sung = Pick<Note, "inst" | "pitch" | "sec" | "vel">;

interface Order {
  by: Player;
  args: readonly unknown[];
  /** Struck instruments keep ringing for about this long after the note is over. */
  ring?: number;
  pitched: boolean;
}

const near = (s: number): number => Math.round(s * 25) / 25;
/** Three ways of striking are enough, so that not every note has to be computed. */
const touch = (v: number): number => (v < 0.4 ? 0.35 : v < 0.6 ? 0.55 : 0.75);

/** What has to be computed for one note of an instrument. */
export function orderOf({ inst, sec, vel }: Sung, pitch: number | undefined, notes: readonly number[], bpm: number): Order {
  switch (inst) {
    case "bass":
      return { by: "bass", args: [pitch, touch(vel), sec > 0.9 ? 2.2 : 1.1], ring: 0.07, pitched: true };
    case "rhodes":
      return { by: "rhodes", args: [pitch, touch(vel), sec > 1 ? 3 : 1.2], ring: 0.2, pitched: true };
    case "vibes":
      return { by: "vibes", args: [pitch, touch(vel), sec > 0.7 ? 3 : 1.6], ring: 1.1, pitched: true };
    case "tambal":
      return { by: "tambal", args: [pitch, touch(vel)], ring: 0.5, pitched: true };
    case "trumpet":
      return { by: "trumpet", args: [pitch, near(near(sec) * 0.94), touch(vel)], pitched: true };
    case "bari":
      return { by: "bari", args: [pitch, near(near(sec) * 0.86), touch(vel)], pitched: true };
    case "brass":
      return { by: "brass", args: [notes, near(sec), touch(vel)], pitched: true };
    case "swirl":
      return { by: "swirl", args: [60 / bpm], pitched: false };
    case "ghost":
      return { by: "snare", args: [1, true], pitched: false };
    case "bongohi":
      return { by: "bongo", args: [true, 1], pitched: false };
    case "bongolo":
      return { by: "bongo", args: [false, 1], pitched: false };
    case "vinyl":
      return { by: "vinyl", args: [], pitched: false };
    default:
      return { by: inst, args: [1], pitched: false };
  }
}

/** Every note that has been asked for, once. Needs no speakers, so all of it can be ready before the first click. */
export class Notebook {
  readonly parts = { menu: menu(), run: run() } as const;
  private readonly asked = new Map<string, Promise<void>>();
  private readonly waves = new Map<string, Wave>();
  private readonly buffers = new Map<string, AudioBuffer>();

  constructor(readonly workshop: Workshop) {}

  private ask(order: Order): string {
    const key = `${order.by}|${order.args.join("|")}`;
    if (!this.asked.has(key)) {
      this.asked.set(
        key,
        this.workshop.make({ what: "note", by: order.by, args: order.args }).then(([wave]) => {
          // Nothing with a pitch reaches 9 kHz: half the samples are enough, and half the memory
          this.waves.set(key, order.pitched ? (wave!.filter((_, i) => i % 2 === 0) as Wave) : wave!);
        }),
      );
    }
    return key;
  }

  /** Null while it is still being made. */
  buffer(ctx: BaseAudioContext, order: Order): AudioBuffer | null {
    const key = this.ask(order);
    const ready = this.buffers.get(key);
    if (ready) return ready;
    const wave = this.waves.get(key);
    if (!wave) return null;
    const buffer = ctx.createBuffer(1, wave.length, order.pitched ? SR / 2 : SR);
    buffer.getChannelData(0).set(wave);
    this.buffers.set(key, buffer);
    this.waves.delete(key);
    return buffer;
  }

  /** Every sound a part needs. */
  prepare(which: PartName): Promise<unknown> {
    const part = this.parts[which];
    const keys = new Set<string>();
    const all: readonly Sung[] = [...part.notes, ...(which === "menu" ? [{ inst: "vinyl", pitch: [], sec: 1, vel: 1 } as const] : [DOWN, ...comment(part.bpm)])];
    for (const note of all) for (const order of ordersOf(note, part.bpm)) keys.add(this.ask(order));
    return Promise.all([...keys].map((k) => this.asked.get(k)));
  }
}

/** One for each note of a chord, except for the horns, who breathe together. */
function ordersOf(note: Sung, bpm: number): Order[] {
  const single = note.inst === "brass" || note.pitch.length === 0;
  return single ? [orderOf(note, undefined, note.pitch, bpm)] : note.pitch.map((m) => orderOf(note, m, note.pitch, bpm));
}

/** What the horns have to say when many fall at once: [beats from the first], in a rhythm of three. */
function comment(bpm: number): (Sung & { t: number })[] {
  const beat = 60 / bpm;
  return [
    { inst: "brass", pitch: HIT.chord, sec: 0.4 * beat, vel: 0.8, t: 0 },
    { inst: "brass", pitch: HIT.chord, sec: 1.6 * beat, vel: 0.8, t: 0.75 },
    { inst: "bass", pitch: [HIT.bass], sec: 1.6, vel: 0.8, t: 0.75 },
    { inst: "kick", pitch: [], sec: 0.2, vel: 0.8, t: 0.75 },
    { inst: "ride", pitch: [], sec: 0.2, vel: 0.7, t: 0.75 },
  ];
}

interface Deck {
  part: Part;
  name: PartName;
  mood: Mood;
  /** How much faster than written, and how many semitones higher. */
  tempo: number;
  shift: number;
  /** When it started, how many times round, and which note is next. */
  t0: number;
  round: number;
  i: number;
  dry: GainNode;
  wet: GainNode;
  gates: Map<Layer, readonly [GainNode, GainNode]>;
  strips: Map<string, AudioNode>;
  playing: Set<AudioBufferSourceNode>;
}

export class Band {
  private readonly mix: GainNode;
  /** Closes when you fall, in a pause and while you choose. */
  private readonly lid: BiquadFilterNode;
  private readonly level: GainNode;
  /** Steps back when something has to be heard. */
  private readonly side: GainNode;
  readonly out: GainNode;
  private readonly room: ConvolverNode;
  private deck: Deck | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private turn = 0;

  constructor(
    private readonly ctx: AudioContext,
    to: AudioNode,
    private readonly notes: Notebook,
  ) {
    this.mix = ctx.createGain();
    this.lid = ctx.createBiquadFilter();
    this.lid.type = "lowpass";
    this.lid.frequency.value = OPEN;
    this.lid.Q.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -17;
    comp.knee.value = 14;
    comp.ratio.value = 3;
    comp.attack.value = 0.012;
    comp.release.value = 0.2;
    this.level = ctx.createGain();
    this.side = ctx.createGain();
    this.out = ctx.createGain();
    this.mix.connect(this.lid);
    this.lid.connect(comp);
    comp.connect(this.level);
    this.level.connect(this.side);
    this.side.connect(this.out);
    this.out.connect(to);

    this.room = ctx.createConvolver();
    this.room.normalize = false;
    const back = ctx.createGain();
    back.gain.value = 0.85;
    this.room.connect(back);
    back.connect(this.mix);
    void notes.workshop.make({ what: "note", by: "room", args: [ctx.sampleRate] }).then(([left, right]) => {
      const echo = ctx.createBuffer(2, left!.length, ctx.sampleRate);
      echo.getChannelData(0).set(left!);
      echo.getChannelData(1).set(right!);
      this.room.buffer = echo;
    });
  }

  get mood(): Mood | null {
    return this.deck?.mood ?? null;
  }

  /** How many semitones above the written ones the notes are now, so that the fanfares of the game stay in tune with them. */
  get shift(): number {
    return this.deck?.name === "run" ? this.deck.shift : 0;
  }

  // ---------- Decks ----------

  private gain(value: number, to: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }

  private makeDeck(mood: Mood, tempo: number, shift: number, t0: number): Deck {
    const { part: name, layers, loud } = MOODS[mood];
    const part = this.notes.parts[name];
    const deck: Deck = { part, name, mood, tempo, shift, t0, round: 0, i: 0, dry: this.gain(loud, this.mix), wet: this.gain(loud, this.room), gates: new Map(), strips: new Map(), playing: new Set() };
    for (const layer of new Set(part.notes.map((n) => n.layer))) {
      const on = layers.includes(layer) ? 1 : 0;
      deck.gates.set(layer, [this.gain(on, deck.dry), this.gain(on, deck.wet)]);
    }
    if (name === "menu") {
      const buffer = this.notes.buffer(this.ctx, orderOf({ inst: "vinyl", pitch: [], sec: 1, vel: 1 }, undefined, [], part.bpm));
      if (buffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.connect(this.gain(part.mix.vinyl![0] / 2, deck.dry));
        src.start(t0);
        deck.playing.add(src);
      }
    }
    return deck;
  }

  /** An instrument at the desk: volume, left or right, how much of it goes into the room. */
  private strip(deck: Deck, layer: Layer, inst: Instrument): AudioNode {
    const key = layer + inst;
    const old = deck.strips.get(key);
    if (old) return old;
    const [gain, pan, send] = deck.part.mix[inst] as Channel;
    const [dry, wet] = deck.gates.get(layer)!;
    const side = this.ctx.createStereoPanner();
    side.pan.value = pan;
    side.connect(dry);
    side.connect(this.gain(send, wet));
    const strip = this.gain(gain, side);
    deck.strips.set(key, strip);
    return strip;
  }

  private sing(note: Sung, at: number, to: AudioNode, bpm: number, { tempo = 1, shift = 0, deck = null as Deck | null } = {}): void {
    const { ctx } = this;
    ordersOf(note, bpm).forEach((order, k) => {
      const buffer = this.notes.buffer(ctx, order);
      if (!buffer) return;
      // The fingers of a piano player do not land together
      const start = note.inst === "rhodes" ? at + k * 0.011 : at;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      if (order.pitched && shift) src.playbackRate.value = 2 ** (shift / 12);
      const g = ctx.createGain();
      g.gain.value = note.vel;
      src.connect(g);
      g.connect(to);
      src.start(start);
      const end = start + note.sec / tempo;
      if (order.ring) {
        g.gain.setValueAtTime(note.vel, end);
        g.gain.setTargetAtTime(0, end, order.ring / 3);
        src.stop(end + order.ring * 2.2);
      } else if (order.pitched && tempo > 1) {
        // Written for a slower tempo: cut before the next one
        g.gain.setValueAtTime(note.vel, end);
        g.gain.setTargetAtTime(0, end, 0.02);
        src.stop(end + 0.15);
      }
      if (!deck) return;
      deck.playing.add(src);
      src.onended = () => deck.playing.delete(src);
    });
  }

  /** Hands over the notes up to `until`. Those already missed (a hidden tab) are skipped, or they would all sound at once. */
  private schedule(deck: Deck, until: number): void {
    const { notes, length } = deck.part;
    const now = this.ctx.currentTime - 0.05;
    for (;;) {
      const note = notes[deck.i]!;
      const at = deck.t0 + (deck.round * length + note.at) / deck.tempo;
      if (at > until) return;
      const heard = MOODS[deck.mood].layers.includes(note.layer) || deck.gates.get(note.layer)![0].gain.value > 0.001;
      if (at > now && heard && (note.turn === undefined || note.turn === deck.round % 2)) {
        this.sing(note, at, this.strip(deck, note.layer, note.inst), deck.part.bpm, { tempo: deck.tempo, shift: deck.shift, deck });
      }
      if (++deck.i >= notes.length) {
        deck.i = 0;
        deck.round += 1;
      }
    }
  }

  /** Starts over with `mood`, as soon as its notes are ready. */
  async play(mood: Mood, tempo = 1, shift = 0): Promise<void> {
    const turn = ++this.turn;
    await this.notes.prepare(MOODS[mood].part);
    // Something else was asked for meanwhile
    if (turn !== this.turn) return;
    const now = this.ctx.currentTime;
    const old = this.deck;
    if (old) this.drop(old, 0.5);
    this.level.gain.setTargetAtTime(PLAYS_UP[MOODS[mood].part], now, old ? 0.12 : 0.01);
    this.deck = this.makeDeck(mood, tempo, shift, now + (old ? 0.35 : 0.1));
    this.timer ??= setInterval(() => {
      if (this.deck) this.schedule(this.deck, this.ctx.currentTime + AHEAD);
    }, ROUND_MS);
    this.schedule(this.deck, now + 0.5);
  }

  private drop(deck: Deck, fade: number): void {
    const now = this.ctx.currentTime;
    for (const g of [deck.dry, deck.wet]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(0, now, fade / 4);
    }
    setTimeout(
      () => {
        for (const src of deck.playing) {
          try {
            src.stop();
          } catch {
            // It never started
          }
        }
        deck.dry.disconnect();
        deck.wet.disconnect();
      },
      fade * 1000 + 200,
    );
  }

  stop(fade = 0.8): void {
    this.turn += 1;
    if (this.deck) this.drop(this.deck, fade);
    this.deck = null;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** When the next beat comes, or the next bar, with 4. */
  private next(beats: number, atLeast: number): number {
    const d = this.deck!;
    const b = (60 / (d.part.bpm * d.tempo)) * beats;
    return d.t0 + Math.ceil((this.ctx.currentTime + atLeast - d.t0) / b) * b;
  }

  /** Another mood of the same part: its layers come in on the beat; those of a boss, at the start of a bar. */
  setMood(mood: Mood): void {
    const d = this.deck;
    if (!d || d.mood === mood || MOODS[mood].part !== d.name) return;
    const sharp = mood === "boss" || d.mood === "boss";
    const { layers, loud } = MOODS[mood];
    // Not before what has already been handed over, or the first notes of the new layer would be missing
    const at = this.next(d.name === "run" && !sharp ? 1 : 4, AHEAD + 0.06);
    for (const [layer, gates] of d.gates) {
      const on = layers.includes(layer);
      for (const g of gates) {
        g.gain.cancelScheduledValues(at);
        g.gain.setTargetAtTime(on ? 1 : 0, at - 0.01, on ? 0.015 : sharp ? 0.03 : 0.4);
      }
    }
    const up = loud > MOODS[d.mood].loud;
    for (const g of [d.dry, d.wet]) {
      g.gain.cancelScheduledValues(at);
      g.gain.setTargetAtTime(loud, at - 0.01, up ? 0.03 : 0.7);
    }
    d.mood = mood;
  }

  // ---------- Moments ----------

  /** The horns say something about what has just happened, on the next beat. */
  comment(): void {
    const d = this.deck;
    if (d?.name !== "run") return;
    const at = this.next(1, 0.05);
    const beat = 60 / (d.part.bpm * d.tempo);
    const to = this.gain(0.5, this.mix);
    const echo = this.gain(0.3, this.room);
    to.connect(echo);
    for (const note of comment(d.part.bpm)) this.sing(note, at + note.t * beat, to, d.part.bpm, { shift: d.shift, deck: d });
    setTimeout(() => {
      to.disconnect();
      echo.disconnect();
    }, 5000);
  }

  /** You are down: everything stops but one low note. */
  fall(): void {
    const d = this.deck;
    const to = this.gain(0.9, this.mix);
    this.sing(DOWN, this.ctx.currentTime + 0.03, to, this.notes.parts.run.bpm, { shift: d?.shift ?? 0 });
    setTimeout(() => to.disconnect(), 5000);
    this.stop(0.25);
  }

  /** As if from another room: `hz` is what still gets through; without it, everything. */
  muffle(hz = OPEN): void {
    const t = this.ctx.currentTime;
    const f = this.lid.frequency;
    const now = Math.max(200, Math.min(OPEN, f.value));
    f.cancelScheduledValues(t);
    f.setValueAtTime(now, t);
    f.exponentialRampToValueAtTime(hz, t + (hz < now ? 0.22 : 0.5));
  }

  /** Steps back for `seconds`, then returns. */
  duck(depth: number, seconds: number): void {
    const t = this.ctx.currentTime;
    const { gain } = this.side;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(depth, t, 0.03);
    gain.setTargetAtTime(1, t + seconds, 0.35);
  }
}

const OPEN = 20000;
