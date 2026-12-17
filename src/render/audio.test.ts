import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("virtual:sound-manifest", () => ({
  AVAILABLE_SOUNDS: ["shout.mp3"] as const,
}));

function makeFakeAudioContext() {
  const mkParam = () => ({ value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() });
  const mkNode = () => ({
    connect: vi.fn().mockReturnThis(),
    start: vi.fn(),
    stop: vi.fn(),
    gain: mkParam(),
    frequency: mkParam(),
    type: "sine",
    buffer: null as unknown,
  });
  return {
    state: "running",
    currentTime: 1,
    sampleRate: 44100,
    destination: {},
    createGain: vi.fn(mkNode),
    createOscillator: vi.fn(mkNode),
    createBufferSource: vi.fn(mkNode),
    createBiquadFilter: vi.fn(mkNode),
    createBuffer: vi.fn((_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) })),
    createDynamicsCompressor: vi.fn(() => ({
      connect: vi.fn(),
      threshold: mkParam(),
      knee: mkParam(),
      ratio: mkParam(),
      attack: mkParam(),
      release: mkParam(),
    })),
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn().mockResolvedValue({ duration: 1 }),
  };
}

describe("SoundEngine manifest gating (Review Focus 6)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches only files present in virtual:sound-manifest and falls back to synth for missing voices", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? "audio/mpeg" : null) },
      arrayBuffer: async () => new ArrayBuffer(16),
    });
    const fakeCtx = makeFakeAudioContext();
    const AudioCtxCtor = vi.fn(() => fakeCtx);
    vi.stubGlobal("window", { AudioContext: AudioCtxCtor });
    vi.stubGlobal("fetch", fetchMock);

    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.unlock();
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("sounds/shout.mp3");

    const viteCfg = readFileSync(path.resolve(import.meta.dirname, "../../vite.config.ts"), "utf8");
    expect(viteCfg).toMatch(/base:\s*["']\.\/["']/);

    // Playing any of the new sounds works via synth without throwing or fetching
    for (const s of ["vadim", "basescu", "becali", "iliescu", "holy", "glass"] as const) {
      expect(() => engine.play(s)).not.toThrow();
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(engine.getStatus().samples.vadim).toBe("synth");
    await vi.waitFor(() => {
      expect(engine.getStatus().samples.shout).toBe("loaded");
    });
  });

  it("supports programmatic setVolume/setMuted without playing a chime and clamps 0..1", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => "audio/mpeg" },
      arrayBuffer: async () => new ArrayBuffer(16),
    });
    const fakeCtx = makeFakeAudioContext();
    const masterGainNode = fakeCtx.createGain();
    fakeCtx.createGain.mockReturnValueOnce(masterGainNode);
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fakeCtx) });
    vi.stubGlobal("fetch", fetchMock);

    const { SoundEngine } = await import("./audio");
    const engine = new SoundEngine();
    engine.setVolume(0.4);
    engine.setMuted(true);
    engine.unlock();
    expect(masterGainNode.gain.value).toBe(0);
    expect(engine.getVolume()).toBe(0.4);

    engine.setMuted(false);
    expect(masterGainNode.gain.setTargetAtTime).toHaveBeenLastCalledWith(0.4, 1, 0.015);
    expect(engine.getStatus().playedCount).toBe(0);

    engine.setVolume(2);
    expect(engine.getVolume()).toBe(1);
    engine.setVolume(-1);
    expect(engine.getVolume()).toBe(0);
  });
});
