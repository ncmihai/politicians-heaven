import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const CEDILLA_RE = /[\u015f\u0163\u015e\u0162]/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|html|css)$/.test(entry)) out.push(full);
  }
  return out;
}

describe("Romanian diacritics gate", () => {
  it("contains zero legacy cedillas (ş ţ Ş Ţ) across src/, server/, and index.html", () => {
    const root = path.resolve(import.meta.dirname, "..");
    const serverDir = path.join(root, "server");
    const files = [
      path.join(root, "index.html"),
      ...walk(path.join(root, "src")),
      ...(existsSync(serverDir) ? walk(serverDir) : []),
    ];
    const offending: string[] = [];
    for (const file of files) {
      if (file.endsWith("copy.test.ts")) continue;
      const content = readFileSync(file, "utf8");
      if (CEDILLA_RE.test(content)) offending.push(path.relative(root, file));
    }
    expect(offending).toEqual([]);
  });
});
