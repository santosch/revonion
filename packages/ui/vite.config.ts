import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";

// Library build: dependencies stay external so hosts dedupe them; the CSS is emitted as
// dist/style.css, which hosts import explicitly.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { conditions: ["source", ...defaultClientConditions] },
  // The highlighting worker is a file of its own next to index.js, found relative to it; as a
  // module, it loads each language only when a review needs it.
  base: "./",
  worker: { format: "es" },
  build: {
    lib: {
      entry: { index: "src/index.ts", demo: "demo/demo-bundle.ts" },
      formats: ["es"],
      cssFileName: "style",
    },
    rolldownOptions: {
      external: [
        /^react($|\/)/,
        /^react-dom($|\/)/,
        /^@revonion\//,
        /^shiki($|\/)/,
        /^@dagrejs\//,
        /^react-markdown/,
        /^remark-gfm/,
        /^lucide-react/,
      ],
    },
    sourcemap: true,
  },
});
