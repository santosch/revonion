import { readFile } from "node:fs/promises";
import type { ReviewBundleInput } from "@onion-review/schema";

/** Marks where the bundle JSON goes in the prebuilt viewer. */
export const BUNDLE_PLACEHOLDER = "__ONION_REVIEW_BUNDLE__";

// The whole element is replaced, not just the placeholder: it is unique in the file, because the
// inlined code can't contain "</script" (see scripts/inline.ts). Whitespace may vary (formatters).
const BUNDLE_ELEMENT = new RegExp(
  `<script type="application/json" id="onion-review-bundle">\\s*${BUNDLE_PLACEHOLDER}\\s*</script>`
);

/**
 * JSON that is safe inside `<script type="application/json">`: escaping every `<` rules out
 * `</script>` and `<!--`, which would otherwise end or confuse the script element.
 */
export function scriptSafeJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/** Puts a bundle into the viewer template, giving a self-contained review page. */
export function injectBundle(template: string, bundle: ReviewBundleInput): string {
  if (!BUNDLE_ELEMENT.test(template)) {
    throw new Error("The viewer template has no bundle placeholder. Was it built with `pnpm build`?");
  }
  const title = `#${bundle.pr.number} ${bundle.pr.title} · onion-review`;
  // Replacer functions, so `$` in the JSON isn't read as a replacement pattern.
  return template
    .replace(
      BUNDLE_ELEMENT,
      () => `<script type="application/json" id="onion-review-bundle">${scriptSafeJson(bundle)}</script>`
    )
    .replace("<title>onion-review</title>", () => `<title>${escapeHtml(title)}</title>`);
}

/** The prebuilt single-file viewer (from both src/ and dist/, it sits in ../dist). */
export function viewerTemplate(): Promise<string> {
  return readFile(new URL("../dist/viewer.html", import.meta.url), "utf8");
}

/** A complete, self-contained HTML review page for a bundle. */
export async function renderReviewHtml(bundle: ReviewBundleInput): Promise<string> {
  return injectBundle(await viewerTemplate(), bundle);
}
