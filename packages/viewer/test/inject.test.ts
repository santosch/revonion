import { describe, expect, it } from "vitest";
import { demoBundle } from "@onion-review/ui/demo";
import { BUNDLE_PLACEHOLDER, injectBundle, scriptSafeJson } from "../src/inject";

const template = `<!doctype html><html><head><title>onion-review</title>
<script type="module">const marker = "${BUNDLE_PLACEHOLDER.slice(0, 8)}";</script></head><body>
<script type="application/json" id="onion-review-bundle">
  ${BUNDLE_PLACEHOLDER}
</script></body></html>`;

function embeddedJson(html: string): unknown {
  const match = /<script type="application\/json" id="onion-review-bundle">([\s\S]*?)<\/script>/.exec(html);
  return JSON.parse(match![1]!);
}

describe("scriptSafeJson", () => {
  it("can't end or confuse the script element, and still parses to the same value", () => {
    const value = { body: "</script><!-- <script>alert(1)</script>", sep: "a b c" };
    const json = scriptSafeJson(value);
    expect(json).not.toMatch(/<\/script|<!--|<script/i);
    expect(JSON.parse(json)).toEqual(value);
  });
});

describe("injectBundle", () => {
  it("replaces the bundle element and sets the title", () => {
    const html = injectBundle(template, demoBundle);
    expect(html).not.toContain(BUNDLE_PLACEHOLDER);
    expect(html).toContain("<title>#482 Download invoices as PDF · onion-review</title>");
    expect(embeddedJson(html)).toEqual(JSON.parse(JSON.stringify(demoBundle)));
  });

  it("keeps $ sequences in the bundle as they are", () => {
    const bundle = { ...demoBundle, pr: { ...demoBundle.pr, title: "Cost: $& and $1 <b>" } };
    const html = injectBundle(template, bundle);
    expect(html).toContain("<title>#482 Cost: $&amp; and $1 &lt;b&gt; · onion-review</title>");
    expect((embeddedJson(html) as typeof bundle).pr.title).toBe("Cost: $& and $1 <b>");
  });

  it("refuses a template without the bundle element", () => {
    expect(() => injectBundle("<html></html>", demoBundle)).toThrow(/no bundle placeholder/);
  });
});
