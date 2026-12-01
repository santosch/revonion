import { parseBundle } from "@revonion/schema";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { Revonion } from "../src/Revonion";
import { Markdown } from "../src/primitives/Markdown";

// Rendering on the server is a cheap smoke test: every component of the first screen renders
// without a browser, and nothing reaches for window or document during render.

describe("Revonion", () => {
  it("renders the first page of the demo review with its shell", () => {
    const parsed = parseBundle(demoBundle);
    if (!parsed.ok) throw new Error(parsed.error);
    // React separates adjacent text parts with comment nodes; drop them to match plain text.
    const html = renderToString(
      <Revonion bundle={parsed.value} theme="dark" actions={<button type="button">host action</button>} />
    ).replaceAll("<!-- -->", "");

    expect(html).toContain('data-theme="dark"');
    // top bar: the logo, the PR, the host's actions
    expect(html).toContain('aria-label="Revonion"');
    expect(html).toContain("Download invoices as PDF");
    expect(html).toContain("host action");
    // the sidebar: the big picture with its decisions open, the structure, the groups, submit
    expect(html).toMatch(
      /Big picture[\s\S]*Pre-render every invoice in the background[\s\S]*Unrelated rename in this PR[\s\S]*Structure[\s\S]*Groups[\s\S]*Proven harmless[\s\S]*Submit/
    );
    // the page: the description, the mismatches and the diagrams
    expect(html).toContain("Not in the description");
    expect(html).toContain("Closes #311.");
    // the description's image is the copy downloaded with the review
    expect(html).toContain('src="data:image/svg+xml');
    expect(html).toContain("Where the pieces sit");
    // the footer
    expect(html).toContain("Stop");
    expect(html).toContain("Next");
    // The page's own shortcuts: the root needn't hold the focus.
    expect(html).not.toMatch(/class="rv-root[^"]*"[^>]*tabindex|tabindex="-1"[^>]*class="rv-root/);
  });

  it("keeps the focus inside when embedded with shortcuts only while focused", () => {
    const parsed = parseBundle(demoBundle);
    if (!parsed.ok) throw new Error(parsed.error);
    const html = renderToString(<Revonion bundle={parsed.value} shortcuts="within" />);
    // A click on something that can't take the focus gives it to the review's root, not the host.
    expect(html).toMatch(/^<div data-theme="system" tabindex="-1" class="rv-root[^"]*rv:outline-none/);
  });

  it("has one cog in its top bar for the settings, and no diff switch of its own", () => {
    const parsed = parseBundle(demoBundle);
    if (!parsed.ok) throw new Error(parsed.error);
    const html = renderToString(<Revonion bundle={parsed.value} />);
    expect(html.match(/aria-label="Settings"/g)).toHaveLength(2); // the cog, and its window
    expect(html).not.toContain('aria-label="Diff view"');
    expect(html).not.toContain('aria-label="Keyboard shortcuts"');
  });
});

describe("Markdown", () => {
  it("puts an image's paragraph in a block, since the image's full-screen dialog can't be inside a <p>", () => {
    const html = renderToString(
      <Markdown>
        {
          "Before ![shot](https://example.com/a.png) after\n\n[![linked](https://example.com/b.png)](https://example.com)\n\nPlain text."
        }
      </Markdown>
    );
    expect(html.match(/<dialog/g)).toHaveLength(2);
    // No <dialog> between a <p> and its end.
    expect(html).not.toMatch(/<p>(?:(?!<\/p>)[\s\S])*<dialog/);
    expect(html).toContain("<p>Plain text.</p>");
  });
});
