export const SETTINGS_STORAGE_KEY = "ph_settings_v1";
export const MAX_PLAYER_NAME_LEN = 16;

export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface GameSettings {
  masterVolume: number;
  /** Of the music alone, under the general one. */
  musicVolume: number;
  muted: boolean;
  defaultCamera: "iso" | "tps";
  mouseSensitivity: number;
  defaultAutoFire: boolean;
  threatBleed: boolean;
  screenShake: boolean;
  atmosphericFog: boolean;
  playerName: string;
}

export const DEFAULT_SETTINGS: Readonly<GameSettings> = {
  masterVolume: 0.78,
  musicVolume: 0.6,
  muted: false,
  defaultCamera: "tps",
  mouseSensitivity: 1.0,
  defaultAutoFire: true,
  threatBleed: true,
  screenShake: true,
  atmosphericFog: true,
  playerName: "Candidat",
};

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;
const WHITESPACE_RE = /\s+/g;

function clampFinite(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return raw < min ? min : raw > max ? max : raw;
}

export function sanitizeLabel(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(CONTROL_CHARS_RE, " ").replace(WHITESPACE_RE, " ").trim().slice(0, maxLen).trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizePlayerName(raw: unknown, fallback = DEFAULT_SETTINGS.playerName): string {
  return sanitizeLabel(raw, MAX_PLAYER_NAME_LEN, fallback);
}

export function sanitizeSettings(raw: unknown): GameSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    masterVolume: clampFinite(obj.masterVolume, 0, 1, DEFAULT_SETTINGS.masterVolume),
    musicVolume: clampFinite(obj.musicVolume, 0, 1, DEFAULT_SETTINGS.musicVolume),
    muted: typeof obj.muted === "boolean" ? obj.muted : DEFAULT_SETTINGS.muted,
    defaultCamera: obj.defaultCamera === "iso" || obj.defaultCamera === "tps" ? obj.defaultCamera : DEFAULT_SETTINGS.defaultCamera,
    mouseSensitivity: clampFinite(obj.mouseSensitivity, 0.5, 2.0, DEFAULT_SETTINGS.mouseSensitivity),
    defaultAutoFire: typeof obj.defaultAutoFire === "boolean" ? obj.defaultAutoFire : DEFAULT_SETTINGS.defaultAutoFire,
    threatBleed: typeof obj.threatBleed === "boolean" ? obj.threatBleed : DEFAULT_SETTINGS.threatBleed,
    screenShake: typeof obj.screenShake === "boolean" ? obj.screenShake : DEFAULT_SETTINGS.screenShake,
    atmosphericFog: typeof obj.atmosphericFog === "boolean" ? obj.atmosphericFog : DEFAULT_SETTINGS.atmosphericFog,
    playerName: sanitizePlayerName(obj.playerName),
  };
}

function resolveDefaultStorage(): SettingsStorage | null {
  try {
    const g = globalThis as { localStorage?: SettingsStorage };
    return g.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadSettings(storage?: Pick<SettingsStorage, "getItem"> | null): GameSettings {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return { ...DEFAULT_SETTINGS };
  try {
    const raw = store.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings, storage?: Pick<SettingsStorage, "setItem"> | null): boolean {
  const store = storage === undefined ? resolveDefaultStorage() : storage;
  if (!store) return false;
  try {
    store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)));
    return true;
  } catch {
    return false;
  }
}
