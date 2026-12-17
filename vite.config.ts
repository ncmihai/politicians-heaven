import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths: cumvoteaza serves the build from a subfolder (/games/politicians-heaven/).
  base: "./",
  server: {
    port: 5174,
  },
});
