import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    // `npm run build:analyze` writes dist/stats.html to spot chunk-size
    // creep inside chunks that are already under the CI budget gate
    // (see scripts/check-initial-bundle.mjs). Driven by --mode instead of
    // an env var so the script works the same in cmd, PowerShell, and sh.
    mode === "analyze"
      ? visualizer({
          filename: "dist/stats.html",
          gzipSize: true,
          brotliSize: true,
        })
      : null,
  ],
  publicDir: "assets-optimized",
  optimizeDeps: {
    exclude: ["@rlrml/player", "@rlrml/subtr-actor"],
  },
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
}));
