import { inWater, LAKE, RIVER_HALF, riverDistance } from "../game/city";
import { windAt } from "../game/crowd";
import type { BiomeKind, CharacterId, PlayerState, RunState } from "../game/types";
import { biomeAt } from "../game/worldGen";
import type { SoundEngine } from "./audio";
import type { Voice } from "./horde";
import type { LocalSound, SoundId } from "./sound/foley";

// What is heard between the big sounds: the city, feet, the horde behind the corner, what each enemy lets out before it does
// something, and how they go down. The simulation knows nothing about these; every player hears their own, from what is on the screen.

/** How much the houses throw back. */
const ECHO: Record<BiomeKind, number> = { plaza: 0.1, teleporter: 0.1, centru: 0.2, birouri: 0.24, blocuri: 0.22, vile: 0.08, parc: 0.05, padure: 0.07, afara: 0.05 };
const GRASS: ReadonlySet<BiomeKind> = new Set(["parc", "vile", "padure", "afara"]);
/** How much of the traffic, and of the trees and the sparrows, is heard in each part of the city. */
const CITY: Record<BiomeKind, readonly [streets: number, trees: number]> = { plaza: [1, 0.15], teleporter: [0.8, 0.2], centru: [1, 0.12], birouri: [1, 0.05], blocuri: [0.75, 0.35], vile: [0.45, 0.8], parc: [0.35, 1], padure: [0.15, 1], afara: [0.3, 0.7] };
/** How far from the bank the river is heard. */
const BANK = 9;

/** How high each candidate groans. */
const PITCH: Record<CharacterId, number> = { sosoaca: 1.55, vadim: 0.86, basescu: 0.94, becali: 1.08 };

const SAID: Record<Voice["kind"], Partial<Record<Voice["what"], LocalSound>>> = {
  reporter: { near: "askReporter", fall: "fallReporter" },
  paparazzi: { aim: "aimPaparazzi", fall: "fallPaparazzi" },
  anchor: { near: "askAnchor", fall: "fallAnchor" },
  cameraman: { aim: "aimCameraman", fall: "fallCameraman" },
  editor: { aim: "aimEditor", fall: "fallEditor" },
  cocalar: { near: "askCocalar", fall: "fallCocalar" },
  troll: { near: "askTroll", fall: "fallTroll" },
  bot: { fall: "fallBot" },
  masked: { fall: "fallMasked" },
  voter: { near: "askVoter" },
  turncoat: { fall: "fallCocalar" },
  agent: { fall: "fallReporter" },
  handcuff: { fall: "fallHandcuff" },
};

/** From this many at once, it is one big sound; from this many, the horns have something to say about it. */
const CROWD = 5;
const ORCHESTRA = 9;
/** The wind is heard this long before it turns. */
const WIND_WARNING = 1;
/** How far the horde is heard. */
const EARSHOT = 27;
const WEAK = 0.3;

/** So many a second, and so many saved up: whoever comes after that goes unheard. */
class Budget {
  private left: number;
  constructor(
    private readonly perSecond: number,
    private readonly most: number,
  ) {
    this.left = most;
  }
  refill(dt: number): void {
    this.left = Math.min(this.most, this.left + dt * this.perSecond);
  }
  take(): boolean {
    if (this.left < 1) return false;
    this.left -= 1;
    return true;
  }
}

export interface View {
  mode: "iso" | "tps";
  yaw: number;
}

/** Which way is right on the screen. */
export function screenRight(view: View): { x: number; z: number } {
  return view.mode === "iso" ? { x: Math.SQRT1_2, z: -Math.SQRT1_2 } : { x: -Math.cos(view.yaw), z: Math.sin(view.yaw) };
}

export class Soundscape {
  private readonly falls: Voice[] = [];
  private readonly budgets = { near: new Budget(1, 1), aim: new Budget(2.5, 3), lens: new Budget(0.6, 1), fall: new Budget(4.5, 3) };
  private readonly later: { left: number; sound: SoundId; x: number; z: number }[] = [];
  private beat = 0;
  private echo = 0.1;
  private streets = 0;
  private trees = 0;
  private struck = false;
  /** Seconds until the wind turned, when it was last looked at. */
  private windLeft = 9;
  /** How many are after you, the near ones counting most. */
  crowd = 0;

  constructor(private readonly audio: SoundEngine) {}

  /** Whether you have been hit since the last time this was asked. */
  wasStruck(): boolean {
    const { struck } = this;
    this.struck = false;
    return struck;
  }

  /** An enemy makes itself heard. */
  readonly say = (v: Voice): void => {
    if (v.what === "fall") {
      this.falls.push(v);
      return;
    }
    const sound = SAID[v.kind][v.what];
    // Cameras turn all the time: most of them do it without a word
    if (sound && this.budgets[v.kind === "cameraman" ? "lens" : v.what].take()) this.audio.play(sound, v);
  };

  /** One foot on the ground. */
  step(p: { x: number; z: number }, mine: boolean): void {
    const sound = inWater(p.x, p.z) ? "stepWater" : GRASS.has(biomeAt(p.x, p.z)) ? "stepGrass" : "stepStone";
    this.audio.play(sound, p, { strength: mine ? 1 : 0.8 });
  }

  /** `from` is whoever dealt the blow: you hear it on that side. */
  hurt(p: Pick<PlayerState, "x" | "z" | "characterId">, mine: boolean, from: { x: number; z: number } | null): void {
    if (mine) this.struck = true;
    let at = { x: p.x, z: p.z };
    if (mine && from) {
      const d = Math.hypot(from.x - p.x, from.z - p.z) || 1;
      at = { x: p.x + ((from.x - p.x) / d) * 4, z: p.z + ((from.z - p.z) / d) * 4 };
    }
    this.audio.play("hurt", at, { strength: 1.15 });
    this.audio.play("grunt", p, { rate: PITCH[p.characterId] });
  }

  /** Something that will be heard in a moment, like a body reaching the ground. */
  soon(seconds: number, sound: SoundId, at: { x: number; z: number }): void {
    this.later.push({ left: seconds, sound, x: at.x, z: at.z });
  }

  /** `live` is false in menus and pauses: then nobody is after you, and the city keeps its voice down. */
  update(state: RunState, local: PlayerState | undefined, view: View, dt: number, live: boolean): void {
    const right = screenRight(view);
    const x = local?.x ?? 0;
    const z = local?.z ?? 0;
    this.echo += (ECHO[biomeAt(x, z)] - this.echo) * (1 - Math.exp(-2 * dt));
    this.audio.listen({ x, z, rightX: right.x, rightZ: right.z, shoulder: view.mode === "tps", echo: this.echo });
    for (const b of Object.values(this.budgets)) b.refill(dt);

    this.dropAll();
    for (let i = this.later.length - 1; i >= 0; i--) {
      const s = this.later[i]!;
      s.left -= dt;
      if (s.left > 0) continue;
      this.later.splice(i, 1);
      this.audio.play(s.sound, s);
    }

    // The city itself
    const [streets, trees] = CITY[biomeAt(x, z)];
    const settle = 1 - Math.exp(-0.7 * dt);
    this.streets += ((live ? streets : 0.35) - this.streets) * settle;
    this.trees += ((live ? trees : 0.1) - this.trees) * settle;
    this.audio.bed("streets", this.streets);
    this.audio.bed("trees", this.trees);
    const bank = Math.min(riverDistance(x, z) - RIVER_HALF, Math.hypot(Math.max(0, Math.abs(x - LAKE.x) - LAKE.rx), Math.max(0, Math.abs(z - LAKE.z) - LAKE.rz)));
    this.audio.bed("water", live && local ? Math.max(0, 1 - Math.max(0, bank) / BANK) ** 1.5 : 0);

    // The horde: many feet and many mouths, from wherever most of them are
    let weight = 0;
    let side = 0;
    let behind = 0;
    if (live && local) {
      for (const e of state.enemies) {
        if (e.hp <= 0 || e.kind === "clock" || e.kind === "handcuff" || e.territorialState === "idle") continue;
        const dx = e.x - x;
        const dz = e.z - z;
        const d = Math.hypot(dx, dz);
        if (d > EARSHOT) continue;
        const w = (1 - d / EARSHOT) ** 2;
        weight += w;
        side += (w * (dx * right.x + dz * right.z)) / Math.max(4, d);
        behind += (w * -(dx * right.z - dz * right.x)) / Math.max(4, d);
      }
    }
    this.crowd = weight;
    const level = 1 - Math.exp(-weight / 9);
    const pan = weight > 0 ? (side / weight) * 0.75 : 0;
    const back = view.mode === "tps" && weight > 0 ? Math.max(0, behind / weight) : 0;
    this.audio.bed("feet", level, pan, back);
    this.audio.bed("murmur", level, pan, back);

    // The turncoats around you are about to turn
    const { left } = windAt(state.elapsed);
    if (live && local && this.windLeft > WIND_WARNING && left <= WIND_WARNING && state.enemies.some((e) => e.kind === "turncoat" && e.hp > 0 && Math.hypot(e.x - x, e.z - z) < EARSHOT)) this.audio.play("wind");
    this.windLeft = left;

    // Not much left: you hear your own heart
    const share = local && local.status === "alive" ? local.hp / local.maxHp : 1;
    this.beat -= dt;
    if (live && share < WEAK && this.beat <= 0) {
      this.beat = 0.5 + 0.5 * (share / WEAK);
      this.audio.play("heartbeat");
    }
  }

  /** Those who went down since the last frame. */
  private dropAll(): void {
    const all = this.falls.splice(0);
    if (all.length >= CROWD) {
      const mid = all.reduce((m, v) => ({ x: m.x + v.x / all.length, z: m.z + v.z / all.length }), { x: 0, z: 0 });
      this.audio.play("fallCrowd", mid, { strength: Math.min(1.5, 0.8 + all.length / 40) });
      if (all.length >= ORCHESTRA) this.audio.music.comment();
      for (const v of all) if (v.kind === "editor") this.audio.play("fallEditor", v);
      return;
    }
    for (const v of all) if (v.kind === "editor" || this.budgets.fall.take()) this.audio.play(SAID[v.kind].fall!, v);
  }
}
