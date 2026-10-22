import { parseBundle, type LineComment, type ReviewBundle } from "@onion-review/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { emptyAnswers, putLineComment, removeLineComment } from "../src/model/answers";
import { bodyParts, inDiff, rangeText, suggestionBlock } from "../src/model/line-comments";
import { buildReviewDraft, draftToGitHubReview, draftToMarkdown } from "../src/model/output";
import { buildModel } from "../src/model/review-model";

function demo(): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const comment = (patch: Partial<LineComment>): LineComment => ({
  id: "c1",
  path: "src/db/schema.ts",
  side: "new",
  startLine: 20,
  endLine: 21,
  body: "Use an enum column.",
  createdAt: "2026-10-22T10:00:00.000Z",
  ...patch,
});

describe("comment bodies", () => {
  it("splits text and suggestions, keeping their order", () => {
    const body = "Shorter:\n\n```suggestion\nconst a = 1;\n```\n\nOr drop it:\n```suggestion\n```";
    expect(bodyParts(body)).toEqual([
      { kind: "text", at: 0, text: "Shorter:" },
      { kind: "suggestion", at: 10, code: "const a = 1;" },
      { kind: "text", at: 40, text: "Or drop it:" },
      { kind: "suggestion", at: 54, code: "" },
    ]);
  });

  it("fences a suggestion so code with backticks can't close it", () => {
    const block = suggestionBlock("const s = ```x```;");
    expect(block).toBe("````suggestion\nconst s = ```x```;\n````");
    expect(bodyParts(block)).toEqual([{ kind: "suggestion", at: 0, code: "const s = ```x```;" }]);
  });
});

describe("lines of the review", () => {
  it("finds the code of a range on either side, and whether GitHub takes it inline", () => {
    const model = buildModel(demo());
    expect(rangeText(model, comment({}))).toMatch(/invoiceStatus[\s\S]*invoiceKey/);
    expect(inDiff(model, comment({}))).toBe(true);
    expect(inDiff(model, comment({ startLine: 1, endLine: 2 }))).toBe(false);
    expect(inDiff(model, comment({ path: "src/elsewhere.ts" }))).toBe(false);
  });
});

describe("line comments in the review", () => {
  it("adds, replaces and removes comments", () => {
    const empty = emptyAnswers(demo());
    const one = putLineComment(empty, comment({}));
    const edited = putLineComment(one, comment({ body: "Changed." }));
    expect(edited.lineComments.map((c) => c.body)).toEqual(["Changed."]);
    expect(removeLineComment(edited, "c1").lineComments).toEqual([]);
  });

  it("go inline on diff lines and into the body elsewhere, with their code quoted", () => {
    const bundle = demo();
    const model = buildModel(bundle);
    let answers = putLineComment(emptyAnswers(bundle), comment({}));
    answers = putLineComment(answers, comment({ id: "c2", startLine: 1, endLine: 1, body: "Unrelated import?" }));
    answers = putLineComment(answers, comment({ id: "c3", body: "   " }));
    const draft = buildReviewDraft(model, answers);
    expect(draft.comments.map((c) => c.id)).toEqual(["c2", "c1"]);

    const review = draftToGitHubReview(model, draft);
    expect(review.comments).toEqual([
      {
        path: "src/db/schema.ts",
        line: 21,
        side: "RIGHT",
        start_line: 20,
        start_side: "RIGHT",
        body: "Use an enum column.",
      },
    ]);
    expect(review.body).toContain("src/db/schema.ts:1");
    expect(review.body).toContain("Unrelated import?");

    expect(draftToMarkdown(model, draft)).toContain("```typescript\nimport { integer");
  });
});
