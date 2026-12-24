import { AVAILABLE_SOUNDS } from "virtual:sound-manifest";
import { Music } from "./music/music";
import { loudness, SR, type Wave } from "./sound/dsp";
import { BEDS, cook, RECIPES, type BedId, type SoundId } from "./sound/foley";
import { Workshop } from "./sound/workshop";

const MASTER_GAIN = 0.78;
/** Sounds at once. Past this, only what is loud or important still starts. */
const MAX_VOICES = 30;
const DEFAULT_RANGE = 38;
/** What the menu itself needs comes first. */
const FIRST: readonly SoundId[] = ["score", "stamp", "powerup"];

const SAMPLE_FILES: Partial<Record<SoundId, readonly string[]>> = {
  shout: ["shout.mp3"],
  vadim: ["vadim.mp3", "vadim2.mp3"],
  basescu: ["basescu.mp3"],
  becali: ["becali.mp3"],
  iliescu: ["iliescu.mp3"],
};

const AVAILABLE_SET = new Set<string>(AVAILABLE_SOUNDS);

export interface AudioStatus {
  state: string;
  muted: boolean;
  playedCount: number;
  currentTime: number;
  shout: "idle" | "loading" | "loaded" | "fallback";
  samples: Record<string, "loaded" | "synth">;
  lastSound: SoundId | null;
  lastError: string | null;
}

/** Whose ears: where they are, and which way is right on the screen. */
export interface Ears {
  x: number;
  z: number;
  rightX: number;
  rightZ: number;
  /** The camera looks over the candidate's shoulder: what is behind it sounds muffled. From above there is no behind. */
  shoulder: boolean;
  /** 0 to 1: how much the houses around throw back. */
  echo: number;
}

/** How a sound reaches the ears. */
export interface Place {
  gain: number;
  /** -1 left, 1 right. */
  pan: number;
  /** 0 in front, 1 straight behind. */
  back: number;
  /** 0 here, 1 at the edge of hearing. */
  far: number;
}

const HERE: Place = { gain: 1, pan: 0, back: 0, far: 0 };

export function placeOf(ears: Ears, x: number, z: number, range: number): Place {
  const dx = x - ears.x;
  const dz = z - ears.z;
  const distance = Math.hypot(dx, dz);
  const far = Math.min(1, distance / range);
  const gain = (1 - far) ** 1.4;
  if (distance < 1.2) return { gain, pan: 0, back: 0, far };
  // Right next to you, the direction matters less
  const near = Math.min(1, distance / 5);
  const right = (dx * ears.rightX + dz * ears.rightZ) / distance;
  const ahead = (dx * ears.rightZ - dz * ears.rightX) / distance;
  return { gain, pan: right * near * 0.85, back: ears.shoulder ? Math.max(0, -ahead) * near : 0, far };
}

/** A burst of the same sound, waiting to be played as one. */
interface Gathered {
  until: number;
  count: number;
  gain: number;
  pan: number;
  back: number;
  far: number;
}

interface Bed {
  gain: GainNode;
  filter: BiquadFilterNode;
  pan: StereoPannerNode;
}

interface PlayOptions {
  /** Louder than usual (above 1) or softer. */
  strength?: number;
  /** Higher or lower than usual. */
  rate?: number;
}

/**
 * Plays the sounds of sound/foley.ts. All of them are computed when the page loads, in threads of their own; a clip from
 * public/sounds takes the place of one if it is in the manifest (so a missing file is never asked for). Every sound comes
 * from somewhere: louder or softer, left or right, muffled from behind, with some echo between houses. The music comes out
 * through the same door, so together they never go over the top.
 */
export class SoundEngine {
  private readonly workshop = new Workshop();
  readonly music = new Music(this.workshop);
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Where everything but the music goes in. */
  private effects: AudioNode | null = null;
  /** On the way there, for whatever you could do without: it steps back when something has to be heard. */
  private chatter: GainNode | null = null;
  private echo: AudioNode | null = null;
  /** The takes of each sound: as numbers until they are first played, then ready for the sound card. */
  private readonly bank = new Map<SoundId, (Wave | AudioBuffer)[]>();
  private readonly loops = new Map<BedId, Wave>();
  private readonly beds = new Map<BedId, Bed>();
  private preparing = false;
  private readonly sampleBuffers = new Map<SoundId, { buffer: AudioBuffer; gain: number }[]>();
  private readonly sampleRequested = new Set<string>();
  private readonly lastTake = new Map<SoundId, number>();
  private readonly activeSampleSources = new Map<SoundId, AudioBufferSourceNode>();
  private readonly gathered = new Map<SoundId, Gathered>();
  /** When each sound that is playing ends. */
  private voices: number[] = [];
  private ears: Ears = { x: 0, z: 0, rightX: 1, rightZ: 0, shoulder: false, echo: 0 };
  private shoutStatus: "idle" | "loading" | "loaded" | "fallback" = "idle";
  private volume = MASTER_GAIN;
  private muted = false;
  private playedCount = 0;
  private lastSound: SoundId | null = null;
  private lastError: string | null = null;

  isRunning(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }

  getStatus(): AudioStatus {
    const samples: Record<string, "loaded" | "synth"> = {};
    for (const key of Object.keys(SAMPLE_FILES) as SoundId[]) {
      samples[key] = (this.sampleBuffers.get(key)?.length ?? 0) > 0 ? "loaded" : "synth";
    }
    return {
      state: this.ctx ? this.ctx.state : "uninitialized",
      muted: this.muted,
      playedCount: this.playedCount,
      currentTime: this.ctx ? Number(this.ctx.currentTime.toFixed(2)) : 0,
      shout: this.shoutStatus,
      samples,
      lastSound: this.lastSound,
      lastError: this.lastError,
    };
  }

  // ---------- Getting ready ----------

  /** Has everything made, the first things needed first. Needs no click, so it starts with the page. */
  async prepare(): Promise<void> {
    if (typeof window === "undefined" || this.preparing) return;
    this.preparing = true;
    const sound = (id: SoundId): Promise<unknown>[] =>
      Array.from({ length: RECIPES[id].takes ?? 1 }, (_, take) =>
        this.workshop.make({ what: "sound", id, take }).then(([wave]) => this.bank.set(id, [...(this.bank.get(id) ?? []), wave!])),
      );
    const all = FIRST.flatMap(sound);
    if (this.music.on) all.push(this.music.prepare("menu"));
    for (const id of Object.keys(RECIPES) as SoundId[]) if (!FIRST.includes(id)) all.push(...sound(id));
    for (const id of Object.keys(BEDS) as BedId[]) all.push(this.workshop.make({ what: "bed", id }).then(([wave]) => this.loops.set(id, wave!)));
    if (this.music.on) all.push(this.music.prepare("run"));
    await Promise.all(all);
  }

  private bufferOf(wave: Wave): AudioBuffer {
    const buffer = this.ctx!.createBuffer(1, wave.length, SR);
    buffer.getChannelData(0).set(wave);
    return buffer;
  }

  unlock(): void {
    if (typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      this.lastError = "AudioContext unavailable";
      return;
    }

    if (!this.ctx) {
      try {
        this.build(new AudioCtx());
        this.lastError = null;
      } catch (err) {
        this.ctx = null;
        this.lastError = err instanceof Error ? err.message : String(err);
        console.warn("[audio] Failed to create AudioContext:", this.lastError);
        return;
      }
    }
    const ctx = this.ctx!;

    if (ctx.state !== "running") {
      try {
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        // Ignore if silent wake-up fails before resume
      }
      ctx
        .resume()
        .then(() => {
          this.lastError = null;
        })
        .catch((err) => {
          this.lastError = err instanceof Error ? err.message : String(err);
        });
    }
    this.loadSamples();
  }

  /**
   * The effects go through a compressor, so that a big fight stays one picture; then they meet the music, one volume for
   * both, and a soft ceiling, so that nothing crackles.
   */
  private build(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    const effects = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 14;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.005;
    comp.release.value = 0.16;
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 1.5) * 0.92);
    // Thuds have a bottom that no laptop plays, but that would take up all the room
    const floor = ctx.createBiquadFilter();
    floor.type = "highpass";
    floor.frequency.value = 46;
    effects.connect(floor);
    floor.connect(comp);
    comp.connect(master);
    master.connect(ceiling);
    ceiling.connect(ctx.destination);

    // The street: a few walls close by, then a tail that darkens
    const street = ctx.createConvolver();
    street.normalize = false;
    void this.workshop.make({ what: "note", by: "room", args: [ctx.sampleRate, 1, 0.75] }).then(([left, right]) => {
      const tail = ctx.createBuffer(2, left!.length, ctx.sampleRate);
      tail.getChannelData(0).set(left!);
      tail.getChannelData(1).set(right!);
      street.buffer = tail;
    });
    street.connect(effects);
    const chatter = ctx.createGain();
    chatter.connect(effects);

    this.ctx = ctx;
    this.master = master;
    this.effects = effects;
    this.chatter = chatter;
    this.echo = street;
    this.music.connect(ctx, master);
  }

  /** Load only what virtual:sound-manifest lists (zero 404 requests for absent optional files). */
  private loadSamples(): void {
    for (const [sound, files] of Object.entries(SAMPLE_FILES) as [SoundId, readonly string[]][]) {
      let anyAvailable = false;
      for (const filename of files) {
        if (this.sampleRequested.has(filename)) {
          if (AVAILABLE_SET.has(filename)) anyAvailable = true;
          continue;
        }
        this.sampleRequested.add(filename);
        if (!AVAILABLE_SET.has(filename)) continue;
        anyAvailable = true;
        if (sound === "shout" && this.shoutStatus === "idle") this.shoutStatus = "loading";
        // Relative to the page so the build works when hosted from a subfolder (e.g. /games/politicians-heaven/)
        fetch(`sounds/${filename}`)
          .then((res) => {
            if (!res.ok) return Promise.reject(new Error(`HTTP ${res.status}`));
            const ct = res.headers.get("content-type") ?? "";
            if (ct && !ct.toLowerCase().startsWith("audio/")) {
              return Promise.reject(new Error(`Unexpected content-type: ${ct}`));
            }
            return res.arrayBuffer();
          })
          .then((buf) => (this.ctx ? this.ctx.decodeAudioData(buf.slice(0)) : Promise.reject(new Error("no ctx"))))
          .then((buffer) => {
            const list = this.sampleBuffers.get(sound) ?? [];
            list.push({ buffer, gain: Math.min(2.5, 10 ** ((RECIPES[sound].level - loudness(buffer.getChannelData(0), buffer.sampleRate)) / 20)) });
            this.sampleBuffers.set(sound, list);
            if (sound === "shout") this.shoutStatus = "loaded";
          })
          .catch(() => {
            if (sound === "shout" && (this.sampleBuffers.get("shout")?.length ?? 0) === 0) {
              this.shoutStatus = "fallback";
            }
          });
      }
      if (sound === "shout" && !anyAvailable) this.shoutStatus = "fallback";
    }
  }

  // ---------- Volume ----------

  setVolume(v: number): void {
    const next = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : MASTER_GAIN;
    this.volume = next;
    if (this.master && this.ctx && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) this.play("score");
    return this.muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  // ---------- Playing ----------

  /** Once a frame: where the ears are now. Also lets out the volleys that have been gathering. */
  listen(ears: Ears): void {
    this.ears = ears;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [name, g] of this.gathered) {
      if (now < g.until) continue;
      if (g.count === 0) {
        this.gathered.delete(name);
        continue;
      }
      const { count: n } = g;
      this.start(name, { gain: g.gain, pan: g.pan / n, back: g.back / n, far: g.far / n }, { strength: Math.min(2, Math.sqrt(n)) });
      this.gathered.set(name, { until: now + RECIPES[name].gather! / 1000, count: 0, gain: 0, pan: 0, back: 0, far: 0 });
    }
  }

  /** `at` is where it happens; without a place, it is heard right here. */
  play(name: SoundId, at?: { x?: number; z?: number } | null, options: PlayOptions = {}): void {
    if (this.muted || !this.ctx || !this.master) return;
    if (this.ctx.state !== "running") {
      this.ctx
        .resume()
        .then(() => this.playNow(name, at, options))
        .catch(() => {});
      return;
    }
    this.playNow(name, at, options);
  }

  private playNow(name: SoundId, at: { x?: number; z?: number } | null | undefined, options: PlayOptions): void {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const { range = DEFAULT_RANGE, gather = 25 } = RECIPES[name];
    const place = at?.x === undefined || at.z === undefined ? HERE : placeOf(this.ears, at.x, at.z, range);
    if (place.gain < 0.015) return;
    const now = this.ctx.currentTime;
    const waiting = this.gathered.get(name);
    if (waiting && now < waiting.until) {
      waiting.count += 1;
      waiting.gain = Math.max(waiting.gain, place.gain);
      waiting.pan += place.pan;
      waiting.back += place.back;
      waiting.far += place.far;
      // Too close together to be two sounds, and nobody asked for them to add up
      if (!RECIPES[name].gather) waiting.count = 0;
      return;
    }
    this.gathered.set(name, { until: now + gather / 1000, count: 0, gain: 0, pan: 0, back: 0, far: 0 });
    this.start(name, place, options);
  }

  private start(name: SoundId, place: Place, { strength = 1, rate = 1 }: PlayOptions = {}): void {
    const ctx = this.ctx!;
    const recipe = RECIPES[name];
    const now = ctx.currentTime;
    this.voices = this.voices.filter((end) => end > now);
    if (this.voices.length >= MAX_VOICES && !recipe.must && place.gain * strength < 0.7) return;
    this.playedCount += 1;
    this.lastSound = name;

    const clips = this.sampleBuffers.get(name);
    let length: number;
    if (clips && clips.length > 0) {
      const { buffer, gain } = clips[this.pick(name, clips.length)]!;
      try {
        this.activeSampleSources.get(name)?.stop();
      } catch {
        // Ignore if already ended
      }
      const src = this.source(buffer, this.channel(place, strength * gain, recipe.must), rate);
      this.activeSampleSources.set(name, src);
      src.onended = () => {
        if (this.activeSampleSources.get(name) === src) this.activeSampleSources.delete(name);
      };
      length = buffer.duration;
    } else {
      // Needed before it was made: then it is made now
      const takes = this.bank.get(name) ?? [cook(name)];
      this.bank.set(name, takes);
      const k = this.pick(name, takes.length);
      const take = takes[k]!;
      const buffer = take instanceof Float32Array ? this.bufferOf(take) : take;
      takes[k] = buffer;
      // Never twice quite the same, unless it has to be in tune
      const turn = recipe.tuned ? 2 ** (this.music.shift / 12) : 0.965 + Math.random() * 0.07;
      this.source(buffer, this.channel(place, strength, recipe.must), rate * turn);
      length = buffer.duration;
    }
    this.voices.push(now + length);
    if (recipe.solo && place.gain * strength > 0.3) this.music.duck(0.42, Math.min(4, length * 0.7));
    if (recipe.must && place.gain * strength > 0.25) {
      const { gain } = this.chatter!;
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(0.55, now, 0.02);
      gain.setTargetAtTime(1, now + Math.min(1, length * 0.6), 0.2);
    }
  }

  /** Which version of a sound: never the same one twice in a row. */
  private pick(name: SoundId, count: number): number {
    const last = this.lastTake.get(name);
    const take = count < 2 ? 0 : last === undefined ? Math.floor(Math.random() * count) : (last + 1 + Math.floor(Math.random() * (count - 1))) % count;
    this.lastTake.set(name, take);
    return take;
  }

  private source(buffer: AudioBuffer, out: AudioNode, rate: number): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    if (rate !== 1) src.playbackRate.value = rate;
    src.connect(out);
    src.start();
    return src;
  }

  /** From the sound to the speakers: volume, muffled by distance or by your own back, left or right, and some echo. */
  private channel({ gain, pan, back, far }: Place, strength: number, must = false): AudioNode {
    const ctx = this.ctx!;
    const input = ctx.createGain();
    input.gain.value = gain * strength * (1 - 0.15 * back);
    let out: AudioNode = input;
    const muffled = Math.max(back * 0.7, far * 0.75);
    if (muffled > 0.1) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 16000 * 0.12 ** muffled;
      out.connect(f);
      out = f;
    }
    if (Math.abs(pan) > 0.03) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(p);
      out = p;
    }
    out.connect(must ? this.effects! : this.chatter!);
    if (this.ears.echo > 0.01 && this.echo) {
      const send = ctx.createGain();
      send.gain.value = this.ears.echo * (0.25 + 0.4 * far);
      out.connect(send);
      send.connect(this.echo);
    }
    return input;
  }

  /** A sound that never stops, only fades: 0 is silence. */
  bed(id: BedId, level: number, pan = 0, back = 0): void {
    const loop = this.loops.get(id);
    if (!this.ctx || !this.effects || !loop) return;
    let bed = this.beds.get(id);
    if (!bed) {
      if (level <= 0) return;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 9000;
      const side = this.ctx.createStereoPanner();
      const src = this.ctx.createBufferSource();
      src.buffer = this.bufferOf(loop);
      src.loop = true;
      src.connect(gain);
      gain.connect(filter);
      filter.connect(side);
      side.connect(this.effects);
      src.start();
      bed = { gain, filter, pan: side };
      this.beds.set(id, bed);
    }
    const now = this.ctx.currentTime;
    bed.gain.gain.setTargetAtTime(level, now, 0.25);
    bed.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.2);
    bed.filter.frequency.setTargetAtTime(9000 * 0.16 ** back, now, 0.2);
  }
}
