import type { BossKind, EnemyKind, RunState } from "../../game/types";
import type { Workshop } from "../sound/workshop";
import { Band, MOODS, Notebook, type Mood } from "./band";

// Decides what the band plays: a romance in the menu, and in the city as much of the chase as the moment asks for.

/** What the player is looking at. */
export type Scene =
  | { at: "menu" }
  /** With so many friends in the room. */
  | { at: "lobby"; friends: number }
  | { at: "run"; stage: number; mood: Mood; hush: "no" | "choosing" | "paused" }
  /** The front page: a stage won, or the end. */
  | { at: "page" };

const BOSSES: Record<BossKind, true> = { mediaBoss: true, justiceBoss: true, influencer: true, smecher: true, iliescu: true };
export const isBoss = (kind: EnemyKind): boolean => kind in BOSSES;

/** Every stage goes a little faster than the one before, and a semitone higher, up to the third. */
export function pace(stage: number): { tempo: number; shift: number } {
  const step = Math.max(0, Math.min(2, (stage - 1) % 3));
  return { tempo: 1 + 0.035 * step, shift: step };
}

/** From how much of a crowd on: see `Tension`. */
const STREET = 1.1;
const FIGHT = 3.4;
/** How long the band goes on after the crowd has thinned, in seconds. */
const LINGER = 7;

/** How tense it is around you, without changing its mind every second. */
export class Tension {
  private mood: Mood = "calm";
  private left = 0;

  /** `crowd` is how many are after you, the near ones counting most; `blow` is true when you have just been hit. */
  update(state: Pick<RunState, "enemies" | "awayBoss">, crowd: number, blow: boolean, dt: number): Mood {
    const boss = state.awayBoss !== null || state.enemies.some((e) => e.hp > 0 && isBoss(e.kind));
    const want: Mood = boss ? "boss" : crowd >= FIGHT || blow ? "fight" : crowd >= STREET ? "street" : "calm";
    const order: Mood[] = ["calm", "street", "fight", "boss"];
    // Up at once; down only after a while, and from a boss straight away
    if (order.indexOf(want) >= order.indexOf(this.mood) || (this.mood === "boss" && !boss)) {
      this.mood = want;
      this.left = LINGER;
    } else {
      this.left -= dt;
      if (this.left <= 0) {
        this.mood = order[order.indexOf(this.mood) - 1]!;
        this.left = LINGER;
      }
    }
    return this.mood;
  }

  reset(): void {
    this.mood = "calm";
    this.left = 0;
  }
}

/** The mood that goes with a scene. */
export function moodFor(scene: Scene): Mood {
  if (scene.at === "run") return scene.mood;
  if (scene.at === "page") return "page";
  // The band fills up as people come in
  if (scene.at === "lobby") return scene.friends >= 3 ? "menu" : scene.friends === 2 ? "lobby" : "page";
  return "menu";
}

export class Music {
  private readonly notes: Notebook;
  private band: Band | null = null;
  private ctx: AudioContext | null = null;
  private volume = 0.6;
  /** What was asked for last: the part, its tempo and its key. */
  private playing = "";
  private hush = "no";
  /** The band keeps quiet for this long, so that a fanfare can end. */
  private hold = 0;
  /** So that the horns do not comment on everything. */
  private said = 0;

  constructor(workshop: Workshop) {
    this.notes = new Notebook(workshop);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => this.apply());
  }

  get on(): boolean {
    return this.volume > 0;
  }

  /** The menu first: the city comes later. */
  prepare(which: "menu" | "run"): Promise<unknown> {
    return this.notes.prepare(which);
  }

  /** `out` is where the effects of the game come out too, so that together they stay under one ceiling. */
  connect(ctx: AudioContext, out: AudioNode): void {
    this.ctx = ctx;
    this.band = new Band(ctx, out, this.notes);
    this.apply();
  }

  setVolume(volume: number): void {
    this.volume = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0;
    this.apply();
  }

  /** In another tab, the music stops. */
  private apply(): void {
    if (!this.band || !this.ctx) return;
    const hidden = typeof document !== "undefined" && document.hidden;
    this.band.out.gain.setTargetAtTime(hidden ? 0 : LOUDEST * this.volume ** 1.6, this.ctx.currentTime, 0.06);
  }

  /** How many semitones the fanfares have to be raised by. */
  get shift(): number {
    return this.volume > 0 ? (this.band?.shift ?? 0) : 0;
  }

  update(scene: Scene, dt: number): void {
    const { band } = this;
    if (!band) return;
    this.said -= dt;
    this.hold -= dt;
    const mood = moodFor(scene);
    const hush = scene.at === "run" ? scene.hush : "no";
    if (hush !== this.hush) {
      this.hush = hush;
      band.muffle(hush === "paused" ? 260 : hush === "choosing" ? 900 : undefined);
    }
    if (this.hold > 0) return;
    if (this.volume <= 0) {
      if (this.playing) band.stop();
      this.playing = "";
      return;
    }
    const { tempo, shift } = scene.at === "run" ? pace(scene.stage) : { tempo: 1, shift: 0 };
    const key = `${MOODS[mood].part} ${tempo} ${shift}`;
    if (key !== this.playing) {
      this.playing = key;
      void band.play(mood, tempo, shift);
    } else band.setMood(mood);
  }

  /** Many went down at once. */
  comment(): void {
    if (this.said > 0 || this.volume <= 0 || !this.playing.startsWith("run")) return;
    this.said = 9;
    this.band?.comment();
  }

  /** The run, or the stage, is over: the band stops for the fanfare (or for one low note), then plays something to read by. */
  finish(won: boolean): void {
    if (!this.band || !this.playing) return;
    if (won) this.band.stop(0.12);
    else this.band.fall();
    this.playing = "";
    this.hold = won ? 3.4 : 2.6;
  }

  /** Makes room for something that has to be heard. */
  duck(depth: number, seconds: number): void {
    this.band?.duck(depth, seconds);
  }
}

const LOUDEST = 0.85;
