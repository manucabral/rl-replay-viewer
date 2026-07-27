import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  publicDir: "assets-optimized",
  optimizeDeps: {
    exclude: ["@rlrml/player", "@rlrml/subtr-actor"],
  },
  build: {
    target: "es2022",
    sourcemap: true,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("three")) return "three";
          if (id.includes("@rlrml")) return "replay-engine";
          return undefined;
        },
      },
    },
  },
});
