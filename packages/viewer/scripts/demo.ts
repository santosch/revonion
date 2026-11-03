// Writes dist/demo.html: the demo review as a single file you can open by double-clicking.
// Run with `pnpm --filter @revonion/viewer demo` after `pnpm build`.
import { writeFile } from "node:fs/promises";
import { demoBundle } from "@revonion/ui/demo";
import { renderReviewHtml } from "../src/inject.ts";

const target = new URL("../dist/demo.html", import.meta.url);
await writeFile(target, await renderReviewHtml(demoBundle));
console.log(`Wrote ${target.pathname}`);
