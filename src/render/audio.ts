import { AVAILABLE_SOUNDS } from "virtual:sound-manifest";
import type { SoundName } from "../game/types";

const MASTER_GAIN = 0.78;

const SAMPLE_FILES: Partial<Record<SoundName, readonly string[]>> = {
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
  lastSound: SoundName | null;
  lastError: string | null;
}

/**
 * Web Audio synthesizer + manifest-gated .mp3 sample loader.
 * Fetches only .mp3 files present in `virtual:sound-manifest` (zero 404 console errors),
 * routes through a soft compressor to avoid clipping when layered weapons fire at once,
 * and falls back cleanly to distinct synth voices for every optional drop-in slot.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly sampleBuffers = new Map<SoundName, AudioBuffer[]>();
  private readonly sampleRequested = new Set<string>();
  private readonly lastVariantIndex = new Map<SoundName, number>();
  private readonly activeSampleSources = new Map<SoundName, AudioBufferSourceNode>();
  private shoutStatus: "idle" | "loading" | "loaded" | "fallback" = "idle";
  private volume = MASTER_GAIN;
  private muted = false;
  private playedCount = 0;
  private lastSound: SoundName | null = null;
  private lastError: string | null = null;
  private readonly lastPlayed = new Map<SoundName, number>();

  isRunning(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }

  getStatus(): AudioStatus {
    const samples: Record<string, "loaded" | "synth"> = {};
    for (const key of Object.keys(SAMPLE_FILES) as SoundName[]) {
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

  unlock(): void {
    if (typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      this.lastError = "AudioContext unavailable";
      return;
    }

    if (!this.ctx) {
      try {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : this.volume;

        if (typeof ctx.createDynamicsCompressor === "function") {
          const comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -10;
          comp.knee.value = 12;
          comp.ratio.value = 6;
          comp.attack.value = 0.003;
          comp.release.value = 0.12;
          master.connect(comp);
          comp.connect(ctx.destination);
        } else {
          master.connect(ctx.destination);
        }

        const length = Math.floor(ctx.sampleRate * 1.5);
        const noise = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

        this.ctx = ctx;
        this.master = master;
        this.noiseBuffer = noise;
        this.lastError = null;
      } catch (err) {
        this.ctx = null;
        this.lastError = err instanceof Error ? err.message : String(err);
        console.warn("[audio] Failed to create AudioContext:", this.lastError);
        return;
      }
    }

    if (this.ctx.state !== "running") {
      try {
        const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // Ignore if silent wake-up fails before resume
      }
      this.ctx
        .resume()
        .then(() => {
          this.lastError = null;
        })
        .catch((err) => {
          this.lastError = err instanceof Error ? err.message : String(err);
        });
    }

    // Load only samples listed in virtual:sound-manifest (zero 404 requests for absent optional files)
    for (const [sound, files] of Object.entries(SAMPLE_FILES) as [SoundName, readonly string[]][]) {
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
          .then((decoded) => {
            const list = this.sampleBuffers.get(sound) ?? [];
            list.push(decoded);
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
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
    if (!this.muted) {
      this.play("score");
    }
    return this.muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, filterType: BiquadFilterType = "lowpass", delay = 0, f1?: number): void {
    if (!this.ctx || !this.master || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(freq, now);
    if (f1) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  play(name: SoundName): void {
    if (this.muted || !this.ctx || !this.master) return;
    if (this.ctx.state !== "running") {
      this.ctx
        .resume()
        .then(() => this.playNow(name))
        .catch(() => {});
      return;
    }
    this.playNow(name);
  }

  private playNow(name: SoundName): void {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== "running") return;

    const nowMs = performance.now();
    const minGap = name === "nerf" || name === "hitConfirm" || name === "coin" || name === "holy" ? 45 : 25;
    const prev = this.lastPlayed.get(name) ?? -Infinity;
    if (nowMs - prev < minGap) return;
    this.lastPlayed.set(name, nowMs);
    this.playedCount += 1;
    this.lastSound = name;

    const buffers = this.sampleBuffers.get(name);
    if (buffers && buffers.length > 0) {
      let idx = 0;
      if (buffers.length > 1) {
        const prevIdx = this.lastVariantIndex.get(name);
        if (prevIdx !== undefined && prevIdx >= 0 && prevIdx < buffers.length) {
          const offset = 1 + Math.floor(Math.random() * (buffers.length - 1));
          idx = (prevIdx + offset) % buffers.length;
        } else {
          idx = Math.floor(Math.random() * buffers.length);
        }
      }
      this.lastVariantIndex.set(name, idx);
      const prevSource = this.activeSampleSources.get(name);
      if (prevSource) {
        try {
          prevSource.stop();
        } catch {
          // Ignore if already ended
        }
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buffers[idx]!;
      src.onended = () => {
        if (this.activeSampleSources.get(name) === src) {
          this.activeSampleSources.delete(name);
        }
      };
      this.activeSampleSources.set(name, src);
      const g = this.ctx.createGain();
      g.gain.value = 0.95;
      src.connect(g);
      g.connect(this.master);
      src.start();
      return;
    }

    switch (name) {
      case "nerf":
        this.tone("triangle", 520, 210, 0.085, 0.26);
        this.noise(0.05, 0.14, 2200, "highpass");
        break;
      case "holy":
        this.tone("sine", 1318, 1760, 0.09, 0.16);
        this.tone("triangle", 1975, 2637, 0.08, 0.09, 0.015);
        break;
      case "glass":
        this.tone("triangle", 2600, 1200, 0.12, 0.22);
        this.tone("sine", 3400, 2100, 0.1, 0.16, 0.03);
        this.noise(0.24, 0.3, 3800, "highpass", 0, 1200);
        break;
      case "hitConfirm":
        this.tone("square", 1550, 2100, 0.045, 0.12);
        this.tone("triangle", 2300, 2300, 0.05, 0.1, 0.025);
        break;
      case "shout":
        this.tone("sawtooth", 420, 300, 0.9, 0.42);
        this.tone("square", 630, 470, 0.9, 0.22);
        this.noise(0.9, 0.3, 1500, "bandpass");
        break;
      case "vadim":
        // Angry descending sawtooth brass rant
        this.tone("sawtooth", 390, 220, 0.22, 0.32, 0);
        this.tone("sawtooth", 460, 195, 0.28, 0.34, 0.18);
        this.tone("square", 290, 140, 0.35, 0.24, 0.42);
        this.noise(0.55, 0.2, 1300, "bandpass");
        break;
      case "basescu":
        // Clinking high ice cubes + warm low chuckle chord
        this.tone("sine", 2900, 2600, 0.08, 0.22, 0);
        this.tone("sine", 3520, 3100, 0.09, 0.2, 0.09);
        [220, 277, 330].forEach((f, i) => this.tone("triangle", f, f * 0.94, 0.24, 0.18, 0.16 + i * 0.04));
        break;
      case "becali":
        // Radiant major-fifth bell/organ choir chord
        [262, 392, 523, 659, 784].forEach((f, i) => this.tone("triangle", f, f * 1.01, 0.55, 0.14, i * 0.03));
        break;
      case "iliescu":
        // Deep ominous clock-chime toll + dramatic low boom
        this.tone("sine", 110, 52, 0.85, 0.42, 0);
        this.tone("triangle", 220, 218, 0.9, 0.26, 0.05);
        this.tone("sine", 330, 326, 0.85, 0.16, 0.1);
        this.noise(0.5, 0.25, 420, "lowpass");
        break;
      case "slide":
        this.noise(0.28, 0.32, 2200, "lowpass", 0, 400);
        this.tone("sine", 200, 95, 0.2, 0.2);
        break;
      case "coin":
        this.tone("triangle", 2400, 3200, 0.07, 0.14);
        this.tone("sine", 3600, 3600, 0.05, 0.11, 0.03);
        break;
      case "boom":
        this.tone("sine", 160, 40, 0.55, 0.46);
        this.noise(0.6, 0.48, 900, "lowpass", 0, 200);
        break;
      case "fire":
        this.noise(0.32, 0.32, 1200, "lowpass", 0, 300);
        break;
      case "puff":
        this.tone("sine", 380, 90, 0.24, 0.32);
        this.noise(0.22, 0.24, 800);
        break;
      case "tornado":
        this.noise(0.8, 0.3, 350, "bandpass", 0, 1400);
        break;
      case "powerup":
        [660, 880, 1320].forEach((f, i) => this.tone("square", f, f * 1.04, 0.11, 0.15, i * 0.07));
        break;
      case "heal":
        [523, 784, 1047, 1568].forEach((f, i) => this.tone("sine", f, f, 0.16, 0.2, i * 0.07));
        break;
      case "score":
        this.tone("triangle", 880, 1320, 0.14, 0.24);
        break;
      case "win":
        [523, 659, 784, 1047].forEach((f, i) => this.tone("triangle", f, f, 0.26, 0.24, i * 0.12));
        break;
      case "bearRoar":
        this.tone("sawtooth", 145, 72, 0.42, 0.36, 0);
        this.tone("square", 98, 56, 0.38, 0.22, 0.05);
        this.noise(0.46, 0.32, 620, "bandpass", 0, 260);
        break;
      case "handcuffFuse":
        // Rising metallic alarm chirp warning of imminent detonation
        this.tone("square", 980, 1480, 0.14, 0.2, 0);
        this.tone("triangle", 1480, 2240, 0.18, 0.22, 0.14);
        this.tone("square", 2100, 2850, 0.14, 0.24, 0.32);
        break;
      case "flash":
        // Paparazzi camera shutter pop + capacitor whine
        this.noise(0.11, 0.34, 4200, "highpass", 0, 1600);
        this.tone("sine", 2600, 4100, 0.12, 0.14, 0.02);
        break;
    }
  }
}
