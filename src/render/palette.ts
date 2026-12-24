/**
 * Colours of the printed look: paper, two inks and a highlighter, which together make the tricolour.
 * The rule in a fight: scenery stays pale, so a full colour always means something.
 * Red on the ground is danger, blue lines are yours, yellow is you and whatever you can use.
 */
export const INK = {
  paper: "#f4f1e6",
  navy: "#14206b",
  deep: "#0f1857",
  red: "#ff4b2e",
  yellow: "#ffd23f",
  blue: "#3d5bd9",
  wash: "#c9d1ee",
} as const;

/** What a stage is printed on: the sky ink and its paper, the light, and the ink that fills the shadows. */
export interface Edition {
  sky: string;
  horizon: string;
  hemiSky: string;
  hemiGround: string;
  sun: string;
  shade: string;
}

/** The same press, other paper: the warm morning edition, a frosty one, then the pink of a sports paper. */
const EDITIONS: readonly [Edition, Edition, Edition] = [
  { sky: "#ff9a55", horizon: "#fff1d8", hemiSky: "#f3f1f4", hemiGround: "#b9abb6", sun: "#fff0d2", shade: "#8088cc" },
  { sky: "#7fa8ee", horizon: "#edf6ff", hemiSky: "#eaf3ff", hemiGround: "#a4b2d6", sun: "#f1f7ff", shade: "#7690d8" },
  { sky: "#f0583f", horizon: "#ffe0d4", hemiSky: "#ffe9e2", hemiGround: "#c3a0b0", sun: "#ffe6d2", shade: "#a878b4" },
];

export function editionOf(stage: number): Edition {
  return EDITIONS[(Math.max(1, Math.floor(stage)) - 1) % 3]!;
}

/** Sound of an effect's colour, in ink: `enemy` colours are the only ones that may print red on the ground. */
const DANGER_COLORS: ReadonlySet<string> = new Set(["#ff4d2e", "#ff3b30", "#ff5c4d", "#ff4d4d", "#ff9248", "#8fd3ff"]);

export function isDanger(color: string): boolean {
  return DANGER_COLORS.has(color.toLowerCase());
}
