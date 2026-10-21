import { parseBundle } from "@onion-review/schema";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { OnionReview } from "../src/OnionReview";

// Rendering on the server is a cheap smoke test: every component of the first screen renders
// without a browser, and nothing reaches for window or document during render.

describe("OnionReview", () => {
  it("renders the first page of the demo review with its shell", () => {
    const parsed = parseBundle(demoBundle);
    if (!parsed.ok) throw new Error(parsed.error);
    // React separates adjacent text parts with comment nodes; drop them to match plain text.
    const html = renderToString(
      <OnionReview bundle={parsed.value} theme="dark" actions={<button type="button">host action</button>} />
    ).replaceAll("<!-- -->", "");

    expect(html).toContain('data-theme="dark"');
    // top bar: the PR, the layers, the host's actions
    expect(html).toContain("Download invoices as PDF");
    expect(html).toMatch(/aria-label="Layers"[\s\S]*Big picture[\s\S]*Architecture[\s\S]*Details[\s\S]*Summary/);
    expect(html).toContain("host action");
    // the map of layer 1: overview, its two decisions, the checkpoint
    expect(html).toMatch(
      /Overview[\s\S]*Pre-render every invoice in the background[\s\S]*Unrelated rename in this PR[\s\S]*Checkpoint/
    );
    // the page: layer 1's overview, with the diagrams
    expect(html).toContain("Layer 1 of 3");
    expect(html).toContain("Where the pieces sit");
    // the footer
    expect(html).toContain("Next");
  });
});
