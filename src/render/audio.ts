import type { SoundName } from "../game/types";

const MASTER_GAIN = 0.78;
// Relative to the page, so the build works under any path (the site serves it from a subfolder).
const SHOUT_URL = "sounds/shout.mp3";

export interface AudioStatus {
  state: string;
  muted: boolean;
  playedCount: number;
  currentTime: number;
  shout: "idle" | "loading" | "loaded" | "fallback";
  lastSound: SoundName | null;
  lastError: string | null;
}

/**
 * Ported Web Audio synthesizer + shout.mp3 loader from dragon-arena/src/audio.js.
 * Unlocks safely on first user gesture, routes through a gentle compressor so layered
 * roguelike weapons stay punchy without clipping, and falls back to HTMLAudioElement
 * or Web Audio synth if shout.mp3 fails to fetch/decode.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private shoutBuffer: AudioBuffer | null = null;
  private shoutStatus: "idle" | "loading" | "loaded" | "fallback" = "idle";
  private muted = false;
  private playedCount = 0;
  private lastSound: SoundName | null = null;
  private lastError: string | null = null;
  private readonly lastPlayed = new Map<SoundName, number>();

  isRunning(): boolean {
    return this.ctx !== null && this.ctx.state === "running";
  }

  getStatus(): AudioStatus {
    return {
      state: this.ctx ? this.ctx.state : "uninitialized",
      muted: this.muted,
      playedCount: this.playedCount,
      currentTime: this.ctx ? Number(this.ctx.currentTime.toFixed(2)) : 0,
      shout: this.shoutStatus,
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
        master.gain.value = this.muted ? 0 : MASTER_GAIN;

        // Soft limiter prevents clipping when 9+ simultaneous weapons fire at once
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

        // Pre-bake 1.5s white noise buffer for explosions/fire/dodge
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
        // 1-sample silent trigger wakes up strict WebKit / embedded Chromium webviews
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

    if (this.shoutStatus === "idle") {
      this.shoutStatus = "loading";
      fetch(SHOUT_URL)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((buf) => (this.ctx ? this.ctx.decodeAudioData(buf.slice(0)) : Promise.reject(new Error("no ctx"))))
        .then((decoded) => {
          this.shoutBuffer = decoded;
          this.shoutStatus = "loaded";
        })
        .catch((err) => {
          this.shoutStatus = "fallback";
          const msg = err instanceof Error ? err.message : String(err);
          console.warn("[audio] shout.mp3 decode fallback:", msg);
        });
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN, this.ctx.currentTime, 0.015);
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

  private playHtmlShoutFallback(): boolean {
    if (typeof Audio === "undefined") return false;
    try {
      const el = new Audio(SHOUT_URL);
      el.volume = Math.min(1, MASTER_GAIN * 0.95);
      void el.play().catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  play(name: SoundName): void {
    if (this.muted) return;
    if (!this.ctx || !this.master) {
      if (name === "shout") this.playHtmlShoutFallback();
      return;
    }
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

    // Light rate-limit on rapid fire / hit / coin sounds
    const nowMs = performance.now();
    const minGap = name === "nerf" || name === "hitConfirm" || name === "coin" ? 45 : 25;
    const prev = this.lastPlayed.get(name) ?? -Infinity;
    if (nowMs - prev < minGap) return;
    this.lastPlayed.set(name, nowMs);
    this.playedCount += 1;
    this.lastSound = name;

    if (name === "shout") {
      if (this.shoutBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.shoutBuffer;
        const g = this.ctx.createGain();
        g.gain.value = 0.95;
        src.connect(g);
        g.connect(this.master);
        src.start();
        return;
      }
      if (this.shoutStatus === "fallback" && this.playHtmlShoutFallback()) {
        return;
      }
    }

    switch (name) {
      case "nerf":
        this.tone("triangle", 520, 210, 0.085, 0.26);
        this.noise(0.05, 0.14, 2200, "highpass");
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
    }
  }
}
