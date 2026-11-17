import type { ReviewBundle } from "@revonion/schema";

const IMG_TAG = /<img\b[^>]*>/gi;
const attribute = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i").exec(tag)?.[1];

/**
 * The PR's description as Markdown: its HTML images become Markdown images (raw HTML isn't
 * rendered), and images downloaded with the review replace their private GitHub addresses.
 */
export function descriptionMarkdown(bundle: ReviewBundle): string {
  const embedded = new Map<string, string>();
  for (const visual of bundle.layers.bigPicture.visuals) {
    if (visual.kind === "screenshot" && visual.source) embedded.set(visual.source, visual.url);
  }
  const local = (src: string) => embedded.get(src) ?? src;
  return bundle.pr.body
    .replace(IMG_TAG, (tag) => {
      const src = attribute(tag, "src");
      return src ? `![${attribute(tag, "alt") ?? ""}](${local(src)})` : "";
    })
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt: string, src: string) => `![${alt}](${local(src)})`);
}
