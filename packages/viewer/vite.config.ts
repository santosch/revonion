import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";

// Builds one JS and one CSS file (no lazy chunks), plus one file per worker, which
// scripts/inline.ts then puts into the HTML, so the viewer is a single file that works offline and
// from file://.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { conditions: ["source", ...defaultClientConditions] },
  // A worker in one file, with every language it may load.
  worker: { format: "iife" },
  build: {
    outDir: "dist/web",
    cssCodeSplit: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    rolldownOptions: { output: { codeSplitting: false } },
    chunkSizeWarningLimit: 4000,
  },
});
