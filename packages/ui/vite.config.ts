import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";

// Library build: dependencies stay external so hosts dedupe them; the CSS is emitted as
// dist/style.css, which hosts import explicitly.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { conditions: ["source", ...defaultClientConditions] },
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
        /^@onion-review\//,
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
