import { describe, expect, it } from "vitest";
import { sentences, styleProblems } from "../src/ai/style.ts";

describe("the writing style check", () => {
  it("splits text into sentences, list items and paragraphs, without counting code", () => {
    expect(sentences("**Heading**\nOne. Two words here.\n\n- A list item\n- `some.code(here)` runs. Next.")).toEqual([
      "**Heading**",
      "One.",
      "Two words here.",
      "A list item",
      "CODE runs.",
      "Next.",
    ]);
  });

  it("finds long sentences, padding and joined clauses in Simplified Technical English", () => {
    const long = Array.from({ length: 30 }, () => "word").join(" ") + ".";
    expect(styleProblems(long, "ste")).toEqual([`30 words (at most 25): "${long}"`]);
    expect(styleProblems("Notably, the job runs twice.", "ste")).toEqual(['padding: "notably"']);
    expect(styleProblems("The job runs twice; nobody notices.", "ste")).toEqual(["a dash or semicolon joins clauses"]);
    expect(styleProblems("The job runs twice. Nobody notices.", "ste")).toEqual([]);
    // Code, entities and words that only contain a phrase don't count.
    expect(styleProblems("Use the shortcuts.\n\n```suggestion\na(); b();\n```\nTom &amp; Jerry.", "ste")).toEqual([]);
  });

  it("holds caveman to 12 words, and doesn't check the detailed style", () => {
    const thirteen = Array.from({ length: 13 }, () => "word").join(" ");
    expect(styleProblems(thirteen, "caveman")).toHaveLength(1);
    expect(styleProblems(`${thirteen} ${thirteen}; notably.`, "detailed")).toEqual([]);
  });
});
