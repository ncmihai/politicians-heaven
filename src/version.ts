import pkg from "../package.json";

export const APP_VERSION: string = pkg.version;

export function formatVersionLabel(version: string = APP_VERSION): string {
  const clean = version.trim().replace(/^v/i, "");
  const major = Number.parseInt(clean.split(".")[0] ?? "0", 10);
  return Number.isFinite(major) && major < 1 ? `ALPHA v${clean}` : `v${clean}`;
}
