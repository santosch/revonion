import { parseBundle } from "@onion-review/schema";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { OnionReview } from "../src/OnionReview";

// Rendering on the server is a cheap smoke test: every component of the first screen renders
// without a browser, and nothing reaches for window or document during render.

describe("OnionReview", () => {
  it("renders the big-picture layer of the demo bundle", () => {
    const parsed = parseBundle(demoBundle);
    if (!parsed.ok) throw new Error(parsed.error);
    // React separates adjacent text parts with comment nodes; drop them to match plain text.
    const html = renderToString(<OnionReview bundle={parsed.value} theme="dark" />).replaceAll("<!-- -->", "");

    expect(html).toContain('data-theme="dark"');
    expect(html).toContain("Download invoices as PDF");
    expect(html).toContain("Layer 1 of 3");
    expect(html).toContain("Pre-render every invoice in the background");
    expect(html).toContain("Where the pieces sit");
  });
});
