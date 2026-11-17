import { describe, expect, it } from "vitest";
import { budgetsFor, sentences, styleProblems } from "../src/ai/style.ts";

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

  it("asks to shorten a text well over its budget, and to drop talk about the review", () => {
    const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
    expect(styleProblems(words(60), "detailed", 40)).toEqual([]);
    expect(styleProblems(words(61), "detailed", 40)).toEqual([
      "61 words (budget 40): shorten it, keep what the reviewer needs",
    ]);
    expect(styleProblems("These are kept groups. An earlier round accepted it.", "detailed")).toEqual([
      'talks about the review, not the code: "kept groups"',
      'talks about the review, not the code: "earlier round"',
    ]);
    // A flag of a command line is code, not the review.
    expect(styleProblems("The flag `--cache` is off by default.", "detailed")).toEqual([]);
  });
});

describe("the word budgets", () => {
  it("keep texts about one thing fixed and let texts about the whole PR grow slowly", () => {
    const tiny = budgetsFor({ changedLines: 2, groups: 1 }, "ste");
    const huge = budgetsFor({ changedLines: 100_000, groups: 60 }, "ste");
    expect(tiny.explanation).toBe(20);
    expect(huge.explanation).toBe(90);
    expect(budgetsFor({ changedLines: 2_600, groups: 9 }, "ste").explanation).toBe(59);
    // Nothing spans groups when there is one.
    expect(tiny.structure).toBe(0);
    expect(budgetsFor({ changedLines: 600, groups: 5 }, "ste").structure).toBe(60);
    expect(huge.structure).toBe(120);
    expect([tiny.context, huge.context, tiny.summary, huge.summary]).toEqual([80, 80, 40, 40]);
    // The styles scale them.
    expect(budgetsFor({ changedLines: 600, groups: 5 }, "detailed").context).toBe(160);
    expect(budgetsFor({ changedLines: 600, groups: 5 }, "caveman").context).toBe(48);
  });
});
