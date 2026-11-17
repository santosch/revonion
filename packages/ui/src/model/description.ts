import type { ReviewBundle } from "@revonion/schema";

const IMG_TAG = /<img\b[^>]*>/gi;
/** `![alt](address "title")`; the title is optional. */
const MD_IMAGE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
/** Fenced code blocks and inline code, which are left as they are. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;

/** An attribute of an HTML tag, in double or single quotes; `src` doesn't match `data-src`. */
function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return match ? (match[1] ?? match[2]) : undefined;
}

/**
 * The PR's description as Markdown: its HTML images become Markdown images (raw HTML isn't
 * rendered), and images downloaded with the review replace their private GitHub addresses. Code
 * is left alone.
 */
export function descriptionMarkdown(bundle: ReviewBundle): string {
  const embedded = new Map<string, string>();
  for (const visual of bundle.layers.bigPicture.visuals) {
    if (visual.kind === "screenshot" && visual.source) embedded.set(visual.source, visual.url);
  }
  const local = (src: string) => embedded.get(src) ?? src;
  return bundle.pr.body
    .split(CODE)
    .map((part, index) =>
      // The split keeps the code parts at odd places.
      index % 2 === 1
        ? part
        : part
            .replace(IMG_TAG, (tag) => {
              const src = attribute(tag, "src");
              return src ? `![${attribute(tag, "alt") ?? ""}](${local(src)})` : "";
            })
            .replace(MD_IMAGE, (_, alt: string, src: string) => `![${alt}](${local(src)})`)
    )
    .join("");
}
