import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bundleJsonSchema, parseAnswers, parseBundle } from "../src/index.js";

const example = (): Record<string, any> =>
  JSON.parse(readFileSync(new URL("./fixtures/example-bundle.json", import.meta.url), "utf8"));

describe("parseBundle", () => {
  it("accepts the example bundle and applies defaults", () => {
    const result = parseBundle(example());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.feedbackChecks).toEqual([]);
    expect(result.value.groups[0]?.outline).toEqual([]);
    expect(result.value.files[0]?.binary).toBe(false);
  });

  it("rejects an unknown schema version", () => {
    const result = parseBundle({ ...example(), schemaVersion: 2 });
    expect(result.ok).toBe(false);
  });

  it("requires a proof for verified-harmless groups", () => {
    const bundle = example();
    delete bundle.groups[0].triage.proof;
    expect(parseBundle(bundle).ok).toBe(false);
  });

  it("requires typical code for atypical questions", () => {
    const bundle = example();
    bundle.questions.push({
      ...bundle.questions[0],
      id: "q-atypical",
      kind: "atypical",
      typical: [],
    });
    expect(parseBundle(bundle).ok).toBe(false);
  });

  it("only accepts web links, so bundles can't inject javascript: URLs", () => {
    const bundle = example();
    bundle.evidence[0].url = "javascript:alert(1)";
    expect(parseBundle(bundle).ok).toBe(false);

    const screenshot = example();
    screenshot.layers.bigPicture.visuals[0].url = "javascript:alert(1)";
    expect(parseBundle(screenshot).ok).toBe(false);
    screenshot.layers.bigPicture.visuals[0].url = "data:image/png;base64,iVBORw0KGgo=";
    expect(parseBundle(screenshot).ok).toBe(true);
  });

  it("reports hunks that belong to no group", () => {
    const bundle = example();
    bundle.groups[0].hunkIds = [];
    const result = parseBundle(bundle);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("hunk h-rename-1 belongs to no group");
  });

  it("reports hunks that belong to two groups", () => {
    const bundle = example();
    bundle.groups[1].hunkIds.push("h-rename-1");
    const result = parseBundle(bundle);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("is in groups g-rename and g-retry");
  });

  it("reports dangling references", () => {
    const bundle = example();
    bundle.questions[1].groupId = "g-missing";
    bundle.questions[2].evidenceIds = ["e-missing"];
    bundle.layers.bigPicture.visuals[1].participants[1].groupId = "g-gone";
    bundle.layers.bigPicture.visuals[1].messages[0].to = "nobody";
    const result = parseBundle(bundle);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("unknown group g-missing");
    expect(result.error).toContain("unknown evidence e-missing");
    expect(result.error).toContain("node worker points to unknown group g-gone");
    expect(result.error).toContain("link to unknown node nobody");
  });
});

describe("parseAnswers", () => {
  it("accepts answers for a round", () => {
    const result = parseAnswers({
      schemaVersion: 1,
      pr: { owner: "acme", repo: "shop", number: 123 },
      round: 1,
      headSha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      answers: [{ questionId: "q-risk-idempotency", optionId: "needs-key", answeredAt: "2026-10-21T10:00:00.000Z" }],
      groupVisits: [{ groupId: "g-rename", state: "skimmed", at: "2026-10-21T10:01:00.000Z" }],
    });
    expect(result.ok).toBe(true);
  });
});

describe("bundleJsonSchema", () => {
  it("produces a JSON Schema", () => {
    const schema = bundleJsonSchema();
    expect(schema.type).toBe("object");
    expect(schema.properties).toHaveProperty("groups");
  });
});
