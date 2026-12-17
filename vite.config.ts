import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const VIRTUAL_ID = "virtual:sound-manifest";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;

function soundManifestPlugin(): Plugin {
  const soundsDir = path.resolve(__dirname, "public/sounds");
  const listMp3s = (): string[] => {
    if (!existsSync(soundsDir)) return [];
    return readdirSync(soundsDir)
      .filter((f) => f.toLowerCase().endsWith(".mp3"))
      .sort();
  };

  return {
    name: "sound-manifest",
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID;
      return null;
    },
    load(id) {
      if (id === RESOLVED_ID) {
        return `export const AVAILABLE_SOUNDS = ${JSON.stringify(listMp3s())};`;
      }
      return null;
    },
    configureServer(server) {
      const soundsPrefix = soundsDir.endsWith(path.sep) ? soundsDir : soundsDir + path.sep;
      const invalidate = (file: string) => {
        if (!file.startsWith(soundsPrefix) || !file.toLowerCase().endsWith(".mp3")) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: "full-reload" });
        }
      };
      server.watcher.on("add", invalidate);
      server.watcher.on("unlink", invalidate);
    },
  };
}

export default defineConfig({
  // Relative asset paths: cumvoteaza serves the build from a subfolder (/games/politicians-heaven/).
  base: "./",
  plugins: [soundManifestPlugin()],
  server: {
    port: 5174,
  },
});
