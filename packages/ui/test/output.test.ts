import { parseBundle, type ReviewBundle } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { emptyAnswers, putLineComment, setAnswer, setLayerStatus } from "../src/model/answers";
import { buildReviewDraft, draftToGitHubReview, draftToMarkdown } from "../src/model/output";
import { buildModel } from "../src/model/review-model";

function demo(): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const now = new Date("2026-10-22T10:00:00.000Z");

describe("buildReviewDraft", () => {
  it("leaves out answers that say everything is fine", () => {
    const bundle = demo();
    let answers = setAnswer(emptyAnswers(bundle), "q-risk-auth", { optionId: "auth" }, now); // change
    answers = setAnswer(answers, "q-risk-instances", { optionId: "single" }, now); // fine
    answers = setAnswer(answers, "q-feedback-id", { optionId: "accept" }, now); // fine
    const draft = buildReviewDraft(buildModel(bundle), answers);
    expect(draft.comments.map((c) => c.questionId)).toEqual(["q-risk-auth"]);
    expect(draft.fineCount).toBe(2);
  });

  it("keeps the reviewer's own words, even next to a fine answer", () => {
    const bundle = demo();
    const answers = setAnswer(
      emptyAnswers(bundle),
      "q-risk-instances",
      { optionId: "single", comment: "We scale out in Q1, revisit then." },
      now
    );
    const [comment] = buildReviewDraft(buildModel(bundle), answers).comments;
    expect(comment?.body).toMatch(
      /^> How many instances does this service run in production\?\n\n\*\*One instance, fine for now\*\*\n\n/
    );
    expect(comment?.body).toMatch(/We scale out in Q1, revisit then\.$/);
  });

  it("writes a decision's comment that stands on its own: question, answer, the facts, the note", () => {
    const bundle = demo();
    const answers = setAnswer(
      emptyAnswers(bundle),
      "q-risk-auth",
      { optionId: "auth", comment: "Must not ship public." },
      now
    );
    const [comment] = buildReviewDraft(buildModel(bundle), answers).comments;
    expect(comment?.body).toBe(
      [
        "> Is this route meant to be public?",
        "**No, add withAuth and an ownership check**",
        "<details><summary>What this was decided on</summary>\n\n" +
          bundle.questions.find((q) => q.id === "q-risk-auth")!.context +
          "\n\n</details>",
        "Must not ship public.",
      ].join("\n\n")
    );
  });

  it("names the options an answer combines", () => {
    const bundle = demo();
    const question = bundle.questions.find((q) => q.id === "q-risk-backfill")!;
    question.options = [
      ...question.options.slice(0, 2),
      { id: "net", label: "Own exit code for network errors", outcome: "change", stopsReview: false, combines: [] },
      { id: "both", label: "Do both changes", outcome: "change", stopsReview: false, combines: [] },
      {
        id: "named",
        label: "Both",
        description: "The two together.",
        outcome: "change",
        stopsReview: false,
        combines: ["net"],
      },
    ];
    const model = buildModel(bundle);
    const body = (optionId: string) =>
      buildReviewDraft(model, setAnswer(emptyAnswers(bundle), question.id, { optionId }, now)).comments[0]!.body;
    // A label that says only "both": the other options that ask for a change.
    expect(body("both")).toContain(
      "**Do both changes**\n- No, existing orders shouldn't be pending\n- Own exit code for network errors\n- Both: The two together."
    );
    // Named ones, as the analysis gave them.
    expect(body("named")).toContain("**Both**: The two together.\n- Own exit code for network errors\n\n");
    // "Allow both, ..." says more than "both": nothing is added.
    expect(body("net")).toContain("**Own exit code for network errors**\n\n<details>");
  });

  it("quotes the code each comment is about, with a link to the lines", () => {
    const bundle = demo();
    const answers = setAnswer(
      emptyAnswers(bundle),
      "q-risk-auth",
      { optionId: "auth", comment: "Must not ship public." },
      now
    );
    const [comment] = buildReviewDraft(buildModel(bundle), answers).comments;
    expect(comment).toMatchObject({
      title: "Invoice route isn't behind withAuth",
      quote: {
        path: "src/api/router.ts",
        startLine: 15,
        endLine: 15,
        code: 'router.get("/orders/:id/invoice.pdf", getInvoicePdf);',
        language: "typescript",
        url: `https://github.com/acme/shop/blob/${bundle.pr.headSha}/src/api/router.ts#L15`,
      },
    });
  });

  it("links old-side lines at the merge base, where the diff's old line numbers come from", () => {
    const bundle = { ...demo() };
    bundle.pr = { ...bundle.pr, mergeBaseSha: "aaaaaaa1111111" };
    const answers = putLineComment(emptyAnswers(bundle), {
      id: "c1",
      path: "src/db/schema.ts",
      side: "old",
      startLine: 18,
      endLine: 18,
      body: "Here.",
      createdAt: now.toISOString(),
    });
    const [comment] = buildReviewDraft(buildModel(bundle), answers).comments;
    expect(comment?.quote?.url).toBe("https://github.com/acme/shop/blob/aaaaaaa1111111/src/db/schema.ts#L18");
  });
});

describe("draftToMarkdown", () => {
  it("writes each point with its location, code and request", () => {
    const bundle = demo();
    const model = buildModel(bundle);
    const answers = setAnswer(emptyAnswers(bundle), "q-risk-auth", { optionId: "auth" }, now);
    const markdown = draftToMarkdown(model, buildReviewDraft(model, answers));
    expect(markdown).toContain("## Review of #482 Download invoices as PDF (round 2)");
    expect(markdown).toContain(
      "**Invoice route isn't behind withAuth** · [`src/api/router.ts:15`](https://github.com/acme/shop/blob/"
    );
    expect(markdown).toContain('```typescript\nrouter.get("/orders/:id/invoice.pdf", getInvoicePdf);\n```');
    expect(markdown).toContain("No, add withAuth and an ownership check");
  });

  it("says so when there is nothing to change, and when the review stopped", () => {
    const bundle = demo();
    const model = buildModel(bundle);
    expect(draftToMarkdown(model, buildReviewDraft(model, emptyAnswers(bundle)))).toContain("nothing to change");
    const stopped = setLayerStatus(emptyAnswers(bundle), "big-picture", "stopped", now, "Decide pre-rendering first.");
    expect(draftToMarkdown(model, buildReviewDraft(model, stopped))).toContain(
      "**Stopped at Big picture.** Decide pre-rendering first."
    );
  });
});

describe("draftToGitHubReview", () => {
  it("puts quoted comments inline on their lines and the rest in the body", () => {
    const bundle = demo();
    const model = buildModel(bundle);
    let answers = setAnswer(emptyAnswers(bundle), "q-risk-backfill", { optionId: "new-only" }, now);
    answers = setAnswer(answers, "q-scope-rename", { optionId: "split" }, now);
    const review = draftToGitHubReview(model, buildReviewDraft(model, answers));
    expect(review.commit_id).toBe(bundle.pr.headSha);
    expect(review.body).toContain(
      "**Unrelated rename in this PR**\n\n> Should the rename stay in this PR?\n\n**Move it to its own PR**"
    );
    expect(review.comments).toEqual([
      {
        path: "db/migrations/0042_invoice_status.sql",
        line: 2,
        side: "RIGHT",
        body: expect.stringMatching(
          /^\*\*Every existing order starts as pending\*\*\n\n> Should historical orders get invoices rendered\?\n\n\*\*No, existing orders shouldn't be pending\*\*\n\n<details>/
        ) as string,
      },
    ]);
  });
});
