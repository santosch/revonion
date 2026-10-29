import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions, defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Use the workspace packages' sources directly: no build step, and HMR across packages.
  resolve: { conditions: ["source", ...defaultClientConditions] },
  // In development, the API comes from a running `onion-review serve` (default port).
  server: { port: 4410, proxy: { "/api": { target: "http://127.0.0.1:4420", changeOrigin: true } } },
  preview: { port: 4410 },
});
