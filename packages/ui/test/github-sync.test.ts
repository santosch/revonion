import {
  parseBundle,
  type GitHubComment,
  type GitHubPost,
  type GitHubReview,
  type GitHubThread,
  type LineComment,
  type ReviewAnswers,
  type ReviewBundle,
} from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { emptyAnswers, putLineComment, removeLineComment, setAnswer, setStop } from "../src/model/answers";
import {
  adoptRemote,
  applyLocal,
  isLocal,
  nextStep,
  otherThreads,
  outgoing,
  recordEdited,
  recordGone,
  recordSent,
  recordSubmitted,
  reviewText,
  threadOf,
  threadsOffCode,
  conversationSummary,
  type SyncStep,
} from "../src/model/github-sync";
import { buildModel, type ReviewModel } from "../src/model/review-model";

function demo(): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const now = new Date("2026-11-04T10:00:00.000Z");

const lineComment = (patch: Partial<LineComment> = {}): LineComment => ({
  id: "c1",
  path: "src/db/schema.ts",
  side: "new",
  startLine: 20,
  endLine: 21,
  body: "Use an enum column.",
  createdAt: now.toISOString(),
  ...patch,
});

const me = { login: "reviewer", avatarUrl: "" };
const remoteComment = (patch: Partial<GitHubComment> = {}): GitHubComment => ({
  id: "PRRC_1",
  author: me,
  body: "Use an enum column.",
  createdAt: now.toISOString(),
  url: "https://github.com/acme/shop/pull/482#discussion_r1",
  pending: true,
  mine: true,
  ...patch,
});
const thread = (patch: Partial<GitHubThread> = {}): GitHubThread => ({
  id: "PRRT_1",
  path: "src/db/schema.ts",
  at: { side: "new", startLine: 20, endLine: 21 },
  resolved: false,
  outdated: false,
  canReply: true,
  canResolve: true,
  comments: [remoteComment()],
  ...patch,
});
const remote = (threads: GitHubThread[] = []): GitHubReview => ({ viewer: me, pending: null, threads });

/** Carries out every step as a GitHub that takes each comment on its lines would. */
function syncAll(model: ReviewModel, answers: ReviewAnswers): { answers: ReviewAnswers; steps: SyncStep[] } {
  const steps: SyncStep[] = [];
  let current = answers;
  for (let step = nextStep(model, current); step; step = nextStep(model, current)) {
    steps.push(step);
    if (isLocal(step)) current = applyLocal(current, step);
    else if (step.kind === "send") {
      current = recordSent(current, step.item, {
        placement: step.item.draft!.inDiff ? "line" : "file",
        commentId: `C-${steps.length}`,
        threadId: `T-${steps.length}`,
        url: `https://github.com/acme/shop/pull/482#discussion_r${steps.length}`,
      });
    } else if (step.kind === "edit") current = recordEdited(current, step.item, step.record);
    else current = recordGone(current, step.record.key);
    if (steps.length > 20) throw new Error("the steps never end");
  }
  return { answers: current, steps };
}

describe("keeping GitHub in step with the review", () => {
  const bundle = demo();
  const model = buildModel(bundle);

  it("sends a new comment, edits it when it changes and deletes it when it's gone", () => {
    const first = syncAll(model, putLineComment(emptyAnswers(bundle), lineComment()));
    expect(first.steps.map((s) => s.kind)).toEqual(["send"]);
    expect(first.answers.github.comments).toMatchObject([
      { key: "line:c1", placement: "line", commentId: "C-1", body: "Use an enum column." },
    ]);

    const edited = syncAll(model, putLineComment(first.answers, lineComment({ body: "Use an enum." })));
    expect(edited.steps).toMatchObject([{ kind: "edit", record: { commentId: "C-1" } }]);
    expect(edited.answers.github.comments[0]).toMatchObject({ body: "Use an enum.", commentId: "C-1" });

    const removed = syncAll(model, removeLineComment(edited.answers, "c1"));
    expect(removed.steps).toMatchObject([{ kind: "delete", record: { commentId: "C-1" } }]);
    expect(removed.answers.github.comments).toEqual([]);
  });

  it("sends a decision's comment once it asks for a change, and takes it back when it doesn't", () => {
    const asked = syncAll(model, setAnswer(emptyAnswers(bundle), "q-risk-auth", { optionId: "auth" }, now));
    expect(asked.steps).toMatchObject([{ kind: "send", item: { key: "decision:q-risk-auth" } }]);
    expect(asked.answers.github.comments[0]!.body).toMatch(/^\*\*Invoice route isn't behind withAuth\*\*\n\n> /);

    const fine = syncAll(model, setAnswer(asked.answers, "q-risk-auth", { optionId: "public" }, now));
    expect(fine.steps.map((s) => s.kind)).toEqual(["delete"]);
  });

  it("puts a comment that isn't about code into the review's text, without asking GitHub", () => {
    const loose = demo();
    loose.questions.find((q) => q.id === "q-risk-auth")!.anchors = [];
    const looseModel = buildModel(loose);
    const { steps, answers } = syncAll(
      looseModel,
      setAnswer(emptyAnswers(loose), "q-risk-auth", { optionId: "auth" }, now)
    );
    expect(steps.map((s) => s.kind)).toEqual(["into-text"]);
    expect(answers.github.comments[0]!.placement).toBe("body");
    expect(reviewText(looseModel, answers)).toContain("**Invoice route isn't behind withAuth**");
  });

  it("leaves comments on GitHub alone when only Revonion's wording of them changes", () => {
    const asked = syncAll(model, setAnswer(emptyAnswers(bundle), "q-risk-auth", { optionId: "auth" }, now)).answers;
    const reworded = demo();
    reworded.questions.find((q) => q.id === "q-risk-auth")!.context = "Other facts.";
    expect(nextStep(buildModel(reworded), asked)).toBeNull();
  });

  it("changes a comment on GitHub where it is, never deleting it with its conversation", () => {
    const sent = syncAll(model, putLineComment(emptyAnswers(bundle), lineComment())).answers;
    const moved = syncAll(model, putLineComment(sent, lineComment({ startLine: 21 })));
    expect(moved.steps).toMatchObject([{ kind: "edit", record: { commentId: "C-1" } }]);
    expect(moved.answers.github.comments[0]!.place).toBe("src/db/schema.ts:new:21-21");
  });
});

describe("taking in what changed on GitHub", () => {
  const bundle = demo();
  const model = buildModel(bundle);
  const sent = syncAll(model, putLineComment(emptyAnswers(bundle), lineComment())).answers;
  const onGitHub = (patch: Partial<GitHubComment> = {}) =>
    remote([thread({ id: "T-1", comments: [remoteComment({ id: "C-1", ...patch })] })]);

  it("changes nothing when GitHub has what was sent", () => {
    expect(adoptRemote(model, sent, onGitHub())).toBe(sent);
  });

  it("takes an edit made on GitHub, without sending it back", () => {
    const adopted = adoptRemote(model, sent, onGitHub({ body: "Edited on GitHub." }));
    expect(adopted.lineComments[0]!.body).toBe("Edited on GitHub.");
    expect(nextStep(model, adopted)).toBeNull();
  });

  it("takes an edit made on GitHub of a comment on the file, without its quoted code", () => {
    const onFile = recordSent(putLineComment(emptyAnswers(bundle), lineComment()), outgoing(model, sent)[0]!, {
      placement: "file",
      commentId: "C-1",
      threadId: "T-1",
      url: "https://github.com/c",
    });
    const quoted = onFile.github.comments[0]!.body;
    expect(quoted).toMatch(/```typescript[\s\S]*\nUse an enum column\.$/);
    const edited = adoptRemote(
      model,
      onFile,
      onGitHub({ body: quoted.replace("Use an enum column.", "Use an enum.") })
    );
    expect(edited.lineComments[0]!.body).toBe("Use an enum.");
    expect(nextStep(model, edited)).toBeNull();
    // With the quote taken out on GitHub, the whole text is the comment.
    expect(adoptRemote(model, onFile, onGitHub({ body: "Just this." })).lineComments[0]!.body).toBe("Just this.");
  });

  it("drops a comment deleted on GitHub, and doesn't send a deleted decision's comment again", () => {
    expect(adoptRemote(model, sent, remote()).lineComments).toEqual([]);

    const decided = syncAll(model, setAnswer(emptyAnswers(bundle), "q-risk-auth", { optionId: "auth" }, now)).answers;
    const adopted = adoptRemote(model, decided, remote());
    expect(adopted.github.comments[0]!.deleted).toBe(true);
    expect(nextStep(model, adopted)).toBeNull();
    // Changed here, it goes out again.
    const changed = setAnswer(adopted, "q-risk-auth", { optionId: "auth", comment: "Please." }, now);
    expect(nextStep(model, changed)).toMatchObject({ kind: "send" });
  });

  it("links a comment already on GitHub for a point of the review instead of sending it twice", () => {
    const answers = setAnswer(emptyAnswers(bundle), "q-risk-auth", { optionId: "auth" }, now);
    const [item] = outgoing(model, answers);
    const draft = item!.draft!;
    const posted = remote([
      thread({
        id: "T-old",
        path: draft.path,
        at: { side: draft.side, startLine: draft.startLine, endLine: draft.endLine },
        comments: [
          remoteComment({
            id: "C-old",
            pending: false,
            body: "**Invoice route isn't behind withAuth**\n\nOlder words.",
          }),
        ],
      }),
    ]);
    const adopted = adoptRemote(model, answers, posted);
    expect(adopted.github.comments).toMatchObject([{ key: "decision:q-risk-auth", commentId: "C-old" }]);
    expect(nextStep(model, adopted)).toBeNull();
  });

  it("takes in a pending comment the reviewer wrote on GitHub, on lines of the reviewed code", () => {
    const adopted = adoptRemote(
      model,
      emptyAnswers(bundle),
      remote([thread({ comments: [remoteComment({ body: "Written on GitHub." })] })])
    );
    expect(adopted.lineComments).toMatchObject([
      { path: "src/db/schema.ts", startLine: 20, body: "Written on GitHub." },
    ]);
    expect(nextStep(model, adopted)).toBeNull();
    // Someone else's comments, and the reviewer's submitted or outdated ones, stay conversations.
    const others = remote([
      thread({ id: "a", comments: [remoteComment({ id: "x", mine: false })] }),
      thread({ id: "b", comments: [remoteComment({ id: "y", pending: false })] }),
      thread({ id: "c", at: null, comments: [remoteComment({ id: "z" })] }),
    ]);
    expect(adoptRemote(model, emptyAnswers(bundle), others).lineComments).toEqual([]);
  });

  it("shows the conversations the review didn't start, and its own one's replies", () => {
    const reply = remoteComment({ id: "R", mine: false, body: "Done." });
    const review = remote([
      thread({ id: "T-1", comments: [remoteComment({ id: "C-1" }), reply] }),
      thread({ id: "T-other", comments: [remoteComment({ id: "X", mine: false })] }),
    ]);
    expect(otherThreads(sent, review).map((t) => t.id)).toEqual(["T-other"]);
    expect(threadOf(sent, review, "line:c1")?.comments).toContain(reply);
  });
});

describe("the review's own text", () => {
  const bundle = demo();
  const model = buildModel(bundle);

  it("holds the reviewer's words and the stop, each only until a submitted review held it", () => {
    let answers = setStop(emptyAnswers(bundle), { where: "Big picture", note: "Decide pre-rendering first." }, now);
    answers = { ...answers, summary: "Thanks, a few things." };
    const text = reviewText(model, answers);
    expect(text).toBe("Thanks, a few things.\n\n---\n\n**Stopped at Big picture.** Decide pre-rendering first.");

    const submitted = recordSubmitted(answers, { url: "https://github.com/x", event: "COMMENT", body: text }, now);
    expect(submitted.summary).toBeUndefined();
    expect(submitted.github.submitted).toMatchObject([{ event: "COMMENT", body: text }]);
    expect(reviewText(model, submitted)).toBe("");
    // New words go out, even when an earlier review said them too.
    expect(reviewText(model, { ...submitted, summary: "Thanks" })).toBe("Thanks");
  });
});

describe("conversations outside the shown code", () => {
  it("go to the first group with their file when no hunk shows their lines", () => {
    const model = buildModel(demo());
    const threads = [
      // src/db/schema.ts is g-model's; its hunk shows new lines 18–22.
      thread({ id: "in-hunk", at: { side: "new", startLine: 20, endLine: 21 } }),
      thread({ id: "unchanged-lines", at: { side: "new", startLine: 80, endLine: 80 } }),
      thread({ id: "changed-since", at: null, outdated: true }),
      thread({ id: "on-file", at: "file" }),
      thread({ id: "other-group", path: "web/src/pages/OrderPage.tsx", at: "file" }),
      thread({ id: "harmless-only", path: "src/orders/repository.ts", at: "file" }),
    ];
    expect(threadsOffCode(model, threads, "g-model").map((t) => t.id)).toEqual([
      "unchanged-lines",
      "changed-since",
      "on-file",
    ]);
    expect(threadsOffCode(model, threads, "g-ui").map((t) => t.id)).toEqual(["other-group"]);
    // A file only proven-harmless groups have isn't on any group's page.
    expect(model.groups.flatMap((g) => threadsOffCode(model, threads, g.id)).map((t) => t.id)).not.toContain(
      "harmless-only"
    );
  });
});

describe("the PR's conversation in the sidebar", () => {
  const post = (patch: Partial<GitHubPost>): GitHubPost => ({
    kind: "review",
    id: "R",
    author: { login: "anna", avatarUrl: "", bot: false },
    body: "",
    createdAt: "2026-11-19T10:00:00Z",
    url: "u",
    mine: false,
    ...patch,
  });
  it("says how much was said, and whether a reviewer's newest verdict asks for changes", () => {
    expect(conversationSummary([])).toEqual([]);
    expect(conversationSummary([post({ verdict: "CHANGES_REQUESTED" }), post({ kind: "comment", id: "C" })])).toEqual([
      "2 on GitHub",
      "changes requested",
    ]);
    // Anna approved later: her newest verdict counts.
    expect(
      conversationSummary([post({ verdict: "CHANGES_REQUESTED" }), post({ id: "R2", verdict: "APPROVED" })])
    ).toEqual(["2 on GitHub"]);
  });
});
