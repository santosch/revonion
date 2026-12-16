import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GraphqlResponseError } from "@octokit/graphql";
import type { CommentDraft } from "@revonion/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conversationOf, githubReviews, historyOf, type GitHubReviews } from "../src/github-review.ts";
import { Reviews } from "../src/reviews.ts";
import { createReviewHandler } from "../src/server.ts";

const REVIEWED = "a".repeat(40);
const NEWER = "b".repeat(40);
const pr = { owner: "acme", repo: "shop", number: 1 };

const refusal = (query: string) =>
  new GraphqlResponseError(
    { method: "POST", url: "/graphql", query },
    {},
    {
      data: null,
      errors: [
        {
          type: "UNPROCESSABLE",
          message: "Line could not be resolved",
          path: ["addPullRequestReviewThread"],
          extensions: {},
          locations: [{ line: 1, column: 1 }],
        },
      ],
    }
  );

interface Fake {
  head?: string;
  /** Files whose content differs between the commits. */
  changed?: string[];
  pending?: { id: string; body: string } | null;
  refuseLines?: boolean;
  refuseFiles?: boolean;
  threads?: unknown[];
  /** The PR's comments: how many there are, and the newest. */
  comments?: { totalCount: number; nodes: unknown[] };
  /** The PR's fields as the lists read them. */
  listing?: Record<string, unknown>;
}

/** A GitHub that answers the requests the review sends, and records them. */
function fakeGitHub(fake: Fake) {
  const sent: { query: string; variables: Record<string, unknown> }[] = [];
  let reviews = 0;
  const call = async (query: string, variables: Record<string, unknown> = {}) => {
    sent.push({ query, variables });
    if (query.includes("headRefOid") && !query.includes("reviewThreads"))
      return {
        repository: {
          pullRequest: {
            id: "PR_1",
            headRefOid: fake.head ?? REVIEWED,
            reviews: {
              nodes: fake.pending && reviews === 0 ? [fake.pending] : reviews > 0 ? [{ id: `R${reviews}` }] : [],
            },
          },
        },
      };
    if (query.includes("object(expression")) {
      const blob = (expression: string) => {
        const [commit, path] = expression.split(":");
        return { oid: commit !== REVIEWED && fake.changed?.includes(path!) ? "new" : "same" };
      };
      const objects = Object.entries(variables).filter(([name]) => /^[ab]\d+$/.test(name));
      return { repository: Object.fromEntries(objects.map(([name, value]) => [name, blob(String(value))])) };
    }
    if (query.includes("reviewThreads")) {
      return {
        viewer: { login: "me", avatarUrl: "" },
        repository: {
          pullRequest: {
            reviews: { nodes: fake.pending ? [fake.pending] : [] },
            reviewThreads: { nodes: fake.threads ?? [], pageInfo: { hasNextPage: false, endCursor: null } },
            ...(fake.comments ? { comments: fake.comments, submitted: { totalCount: 0, nodes: [] } } : {}),
            ...fake.listing,
          },
        },
      };
    }
    if (query.includes("reviews(states: PENDING")) {
      return { repository: { pullRequest: { reviews: { nodes: fake.pending ? [fake.pending] : [] } } } };
    }
    if (query.includes("addPullRequestReviewThread")) {
      const input = variables.input as { subjectType: string };
      if (input.subjectType === "LINE" && fake.refuseLines) throw refusal(query);
      if (input.subjectType === "FILE" && fake.refuseFiles) throw refusal(query);
      return {
        addPullRequestReviewThread: {
          thread: { id: "T1", comments: { nodes: [{ id: "C1", url: "https://github.com/c1" }] } },
        },
      };
    }
    if (query.includes("addPullRequestReview(")) {
      reviews++;
      // Slow enough that a second comment arrives while the review is being started.
      await new Promise((done) => setTimeout(done, 10));
      return { addPullRequestReview: { pullRequestReview: { id: `R${reviews}`, url: "https://github.com/review" } } };
    }
    if (query.includes("addComment(")) {
      const { body } = variables as { body: string };
      return {
        addComment: {
          commentEdge: {
            node: {
              id: "IC9",
              body,
              createdAt: "2026-11-05T09:00:00Z",
              url: "u9",
              viewerDidAuthor: true,
              author: null,
            },
          },
        },
      };
    }
    if (query.includes("submitPullRequestReview")) {
      return { submitPullRequestReview: { pullRequestReview: { id: "R1", url: "https://github.com/submitted" } } };
    }
    return {};
  };
  const client = Object.assign(call, { defaults: () => client, endpoint: {} }) as unknown as Parameters<
    typeof githubReviews
  >[1];
  return { client, sent, started: () => reviews };
}

const draft: CommentDraft = {
  path: "src/a.ts",
  side: "new",
  startLine: 3,
  endLine: 5,
  inDiff: true,
  body: "On the lines.",
  fileBody: "On the file, with the code quoted.",
};

const threadInputs = (sent: { query: string; variables: Record<string, unknown> }[]) =>
  sent.filter((s) => s.query.includes("addPullRequestReviewThread")).map((s) => s.variables.input);

describe("comments on GitHub", () => {
  it("go on their lines, as a range, into a pending review started at the reviewed commit", async () => {
    const { client, sent } = fakeGitHub({});
    const posted = await githubReviews("t", client).comment(pr, REVIEWED, draft);
    expect(posted).toEqual({ placement: "line", commentId: "C1", threadId: "T1", url: "https://github.com/c1" });
    expect(sent.find((s) => s.query.includes("addPullRequestReview("))?.variables).toEqual({
      pr: "PR_1",
      commit: REVIEWED,
    });
    expect(threadInputs(sent)).toEqual([
      {
        pullRequestReviewId: "R1",
        path: "src/a.ts",
        body: "On the lines.",
        subjectType: "LINE",
        side: "RIGHT",
        line: 5,
        startLine: 3,
        startSide: "RIGHT",
      },
    ]);
  });

  it("stay on their lines when the PR moved on but their file didn't", async () => {
    const { client } = fakeGitHub({ head: NEWER, changed: ["src/other.ts"] });
    expect(await githubReviews("t", client).comment(pr, REVIEWED, draft)).toMatchObject({ placement: "line" });
  });

  it("go on their file when their lines changed, are outside the diff, or GitHub can't find them", async () => {
    const moved = fakeGitHub({ head: NEWER, changed: ["src/a.ts"] });
    expect(await githubReviews("t", moved.client).comment(pr, REVIEWED, draft)).toMatchObject({ placement: "file" });
    expect(threadInputs(moved.sent)).toEqual([
      { pullRequestReviewId: "R1", path: "src/a.ts", body: "On the file, with the code quoted.", subjectType: "FILE" },
    ]);

    const outside = fakeGitHub({});
    await githubReviews("t", outside.client).comment(pr, REVIEWED, { ...draft, inDiff: false });
    expect(threadInputs(outside.sent)).toMatchObject([{ subjectType: "FILE" }]);

    const refused = fakeGitHub({ refuseLines: true });
    expect(await githubReviews("t", refused.client).comment(pr, REVIEWED, draft)).toMatchObject({ placement: "file" });
  });

  it("have no place when GitHub takes neither", async () => {
    const { client } = fakeGitHub({ refuseLines: true, refuseFiles: true });
    expect(await githubReviews("t", client).comment(pr, REVIEWED, draft)).toEqual({ placement: "none" });
  });

  it("start one pending review, even when they arrive together, and use the one there is", async () => {
    const fresh = fakeGitHub({});
    const reviews = githubReviews("t", fresh.client);
    await Promise.all([reviews.comment(pr, REVIEWED, draft), reviews.comment(pr, REVIEWED, draft)]);
    expect(fresh.started()).toBe(1);

    const existing = fakeGitHub({ pending: { id: "R-there", body: "" } });
    await githubReviews("t", existing.client).comment(pr, REVIEWED, draft);
    expect(existing.started()).toBe(0);
    expect(threadInputs(existing.sent)).toMatchObject([{ pullRequestReviewId: "R-there" }]);
  });
});

describe("the PR's conversations", () => {
  const node = (id: string, patch: Record<string, unknown>, commit = REVIEWED) => ({
    id,
    path: "src/a.ts",
    originalLine: 7,
    originalStartLine: null,
    diffSide: "RIGHT",
    subjectType: "LINE",
    isOutdated: false,
    isResolved: false,
    viewerCanReply: true,
    viewerCanResolve: true,
    viewerCanUnresolve: false,
    comments: {
      nodes: [
        {
          id: `${id}-c`,
          body: "Why?",
          createdAt: "2026-11-04T10:00:00Z",
          url: "https://github.com/x",
          state: "SUBMITTED",
          viewerDidAuthor: false,
          author: { login: "someone", avatarUrl: "" },
          originalCommit: { oid: commit },
          pullRequestReview: { id: "PRR_1" },
        },
      ],
    },
    ...patch,
  });

  it("are placed in the reviewed code where their lines are the same there", async () => {
    const { client, sent } = fakeGitHub({
      pending: { id: "R1", body: "" },
      changed: ["src/changed.ts"],
      threads: [
        node("here", {}),
        node("same-file", {}, NEWER),
        node("changed-file", { path: "src/changed.ts" }, NEWER),
        node("old-side", { diffSide: "LEFT" }, NEWER),
        node("on-file", { subjectType: "FILE", originalLine: null }),
      ],
    });
    const reviews = githubReviews("t", client);
    const review = await reviews.load(pr, REVIEWED);
    // Files at two commits are compared once: commits don't change.
    await reviews.load(pr, REVIEWED);
    expect(sent.filter((s) => s.query.includes("object(expression"))).toHaveLength(1);
    expect(review.pending).toEqual({ id: "R1", body: "" });
    expect(review.threads.map((t) => [t.id, t.at])).toEqual([
      ["here", { side: "new", startLine: 7, endLine: 7 }],
      ["same-file", { side: "new", startLine: 7, endLine: 7 }],
      ["changed-file", null],
      ["old-side", null],
      ["on-file", "file"],
    ]);
    expect(review.threads[0]).toMatchObject({
      canReply: true,
      canResolve: true,
      comments: [{ mine: false, pending: false, reviewId: "PRR_1" }],
    });
  });
});

describe("what was said on the PR as a whole", () => {
  const author = (login: string, typename = "User") => ({ __typename: typename, login, avatarUrl: "" });
  it("comes with the review, saying how many older entries it leaves out; a comment goes on the PR", async () => {
    const comment = {
      id: "IC1",
      body: "Hi",
      createdAt: "2026-11-04T10:00:00Z",
      url: "u1",
      viewerDidAuthor: false,
      author: author("someone"),
    };
    const { client, sent } = fakeGitHub({
      comments: { totalCount: 130, nodes: [comment] },
      listing: {
        number: 7,
        title: "Invoices",
        url: "https://github.com/acme/shop/pull/7",
        isDraft: true,
        createdAt: "2026-11-01T00:00:00Z",
        updatedAt: "2026-11-02T00:00:00Z",
        headRefOid: REVIEWED,
        state: "OPEN",
        changedFiles: 2,
        additions: 30,
        deletions: 4,
        mergeable: "CONFLICTING",
        author: { login: "ann", avatarUrl: "https://a/ann" },
        repository: { name: "shop", owner: { login: "acme" } },
        reviewRequests: { nodes: [{ requestedReviewer: { login: "bob", avatarUrl: "" } }] },
        latestReviews: { nodes: [] },
        commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
        timelineItems: { nodes: [] },
      },
    });
    const reviews = githubReviews("t", client);
    const review = await reviews.load(pr, REVIEWED);
    // The PR as the lists show it, for the review's top bar.
    expect(review.pr).toMatchObject({
      author: { login: "ann" },
      isDraft: true,
      state: "open",
      mergeable: "conflicting",
      checks: "success",
      reviewers: [{ who: { login: "bob" }, state: "requested" }],
    });
    expect(review.conversation?.map((p) => p.id)).toEqual(["IC1"]);
    expect(review.conversationOmitted).toBe(129);

    const posted = await reviews.commentOnPr(pr, "Thanks!");
    expect(sent.find((s) => s.query.includes("addComment("))?.variables).toEqual({ subject: "PR_1", body: "Thanks!" });
    expect(posted).toMatchObject({ id: "IC9", kind: "comment", body: "Thanks!", mine: true });
  });

  it("gives a submitted review's id and page, and changes its text later", async () => {
    const { client, sent } = fakeGitHub({});
    const reviews = githubReviews("t", client);
    expect(await reviews.submit(pr, REVIEWED, "COMMENT", "Looks good.")).toEqual({
      id: "R1",
      url: "https://github.com/review",
    });
    await reviews.editReview("R1", "Looks good, one nit.");
    await reviews.editPrComment("IC1", "Thanks!");
    expect(sent.find((s) => s.query.includes("updateIssueComment("))?.variables).toEqual({
      id: "IC1",
      body: "Thanks!",
    });
    expect(sent.find((s) => s.query.includes("updatePullRequestReview("))?.variables).toEqual({
      id: "R1",
      body: "Looks good, one nit.",
    });
  });

  it("is its comments and submitted reviews in order, bots marked, reviews with only code comments left out", () => {
    const posts = conversationOf(
      [
        {
          id: "IC1",
          body: "Coverage: 81%",
          createdAt: "2026-11-04T10:00:00Z",
          url: "u1",
          viewerDidAuthor: false,
          author: author("codecov", "Bot"),
        },
        {
          id: "IC2",
          body: "Can you split this?",
          createdAt: "2026-11-04T12:00:00Z",
          url: "u2",
          viewerDidAuthor: true,
          author: author("me"),
        },
      ],
      [
        {
          id: "R1",
          body: "Looks good apart from the retry.",
          state: "CHANGES_REQUESTED",
          submittedAt: "2026-11-04T11:00:00Z",
          url: "u3",
          viewerDidAuthor: false,
          author: author("remy-the-reviewer[bot]"),
        },
        // Only comments on code: they show at their lines.
        {
          id: "R2",
          body: "",
          state: "COMMENTED",
          submittedAt: "2026-11-04T13:00:00Z",
          url: "u4",
          viewerDidAuthor: false,
          author: author("someone"),
        },
        {
          id: "R3",
          body: "",
          state: "APPROVED",
          submittedAt: "2026-11-04T14:00:00Z",
          url: "u5",
          viewerDidAuthor: false,
          author: null,
        },
      ]
    );
    expect(posts.map((p) => [p.id, p.kind, p.author.login, p.author.bot, p.verdict ?? null, p.mine])).toEqual([
      ["IC1", "comment", "codecov", true, null, false],
      ["R1", "review", "remy-the-reviewer[bot]", true, "CHANGES_REQUESTED", false],
      ["IC2", "comment", "me", false, null, true],
      ["R3", "review", "ghost", false, "APPROVED", false],
    ]);
  });
});

describe("the PR's history", () => {
  const me = { login: "me", avatarUrl: "a" };

  it("is its commits, reviews with their comments counted, requests and events, in order, without the pending review", () => {
    const history = historyOf([
      {
        __typename: "PullRequestReview",
        id: "R1",
        state: "APPROVED",
        submittedAt: "2026-11-20T12:00:00Z",
        url: "u1",
        viewerDidAuthor: true,
        body: "",
        commit: { oid: "c1" },
        comments: { totalCount: 3 },
        author: me,
      },
      { __typename: "PullRequestReview", id: "R2", state: "PENDING", submittedAt: null, author: me },
      {
        __typename: "PullRequestCommit",
        commit: {
          oid: "c1",
          committedDate: "2026-11-20T10:00:00Z",
          messageHeadline: "Use the native rule",
          url: "https://github.com/c1",
          author: { name: "Claude", user: null },
        },
      },
      {
        __typename: "ReviewRequestedEvent",
        createdAt: "2026-11-20T11:00:00Z",
        actor: { login: "dev", avatarUrl: "" },
        requestedReviewer: { __typename: "Team", name: "core" },
      },
      { __typename: "MergedEvent", createdAt: "2026-11-21T09:00:00Z", actor: me },
      { __typename: "LabeledEvent", createdAt: "2026-11-21T09:00:00Z" },
    ]);
    expect(history).toEqual([
      {
        kind: "commit",
        oid: "c1",
        at: "2026-11-20T10:00:00Z",
        author: { login: "Claude", avatarUrl: "" },
        headline: "Use the native rule",
        url: "https://github.com/c1",
      },
      {
        kind: "requested",
        at: "2026-11-20T11:00:00Z",
        by: { login: "dev", avatarUrl: "" },
        reviewer: { team: "core" },
      },
      {
        kind: "review",
        id: "R1",
        author: me,
        mine: true,
        verdict: "APPROVED",
        at: "2026-11-20T12:00:00Z",
        url: "u1",
        commit: "c1",
        comments: 3,
        body: "",
      },
      { kind: "merged", at: "2026-11-21T09:00:00Z", by: me },
    ]);
  });
});

describe("the GitHub review on the local server", () => {
  const dir = mkdtempSync(join(tmpdir(), "revonion-github-"));
  const calls: unknown[][] = [];
  const github: GitHubReviews = {
    load: async (...args) => {
      calls.push(["load", ...args]);
      return { viewer: { login: "me", avatarUrl: "" }, pending: null, threads: [] };
    },
    comment: async (...args) => {
      calls.push(["comment", ...args]);
      return { placement: "none" };
    },
    editComment: async (...args) => void calls.push(["edit", ...args]),
    deleteComment: async (...args) => void calls.push(["delete", ...args]),
    reply: async (...args) => {
      calls.push(["reply", ...args]);
      return {
        id: "C",
        author: { login: "me", avatarUrl: "" },
        body: "ok",
        createdAt: "",
        url: "https://x",
        pending: true,
        mine: true,
      };
    },
    resolve: async (...args) => void calls.push(["resolve", ...args]),
    editReview: async (...args) => void calls.push(["edit review", ...args]),
    editPrComment: async (...args) => void calls.push(["edit comment", ...args]),
    commentOnPr: async (...args) => {
      calls.push(["converse", ...args]);
      return {
        kind: "comment",
        id: "IC",
        author: { login: "me", avatarUrl: "", bot: false },
        body: "Thanks!",
        createdAt: "",
        url: "https://x",
        mine: true,
      };
    },
    submit: async (...args) => {
      calls.push(["submit", ...args]);
      return { id: "PRR_new", url: "https://github.com/review" };
    },
  };
  const server = createServer(createReviewHandler({ reviews: new Reviews(dir), viewed: new Error("none"), github }));
  let base = "";
  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    base = `http://127.0.0.1:${port}/api/reviews/acme/shop/1/github`;
  });
  afterAll(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const call = (method: string, path: string, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: { "x-revonion": "1", "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  it("passes each change on for the reviewed commit, and refuses what isn't one", async () => {
    expect((await call("GET", `?headSha=${REVIEWED}`)).status).toBe(200);
    expect((await call("GET", "?headSha=main")).status).toBe(400);
    expect((await call("POST", "/comments", { headSha: REVIEWED, draft })).status).toBe(201);
    expect((await call("POST", "/comments", { headSha: REVIEWED, draft: { ...draft, endLine: 1 } })).status).toBe(400);
    expect((await call("PATCH", "/comments/PRRC_x1", { body: "New." })).status).toBe(200);
    expect((await call("PATCH", "/comments/PRRC_x1", { body: " " })).status).toBe(400);
    expect((await call("DELETE", "/comments/PRRC_x1")).status).toBe(200);
    expect((await call("POST", "/threads/PRRT_1/replies", { headSha: REVIEWED, body: "Done." })).status).toBe(201);
    expect((await call("PUT", "/threads/PRRT_1/resolved", { resolved: true })).status).toBe(200);
    expect((await call("PATCH", "/reviews/PRR_1", { body: "Changed my mind." })).status).toBe(200);
    expect((await call("PATCH", "/reviews/PRR_1", { body: "" })).status).toBe(400);
    expect((await call("POST", "/conversation", { body: "Thanks!" })).status).toBe(201);
    expect((await call("PATCH", "/conversation/IC_1", { body: "Thanks, again!" })).status).toBe(200);
    expect((await call("POST", "/conversation", { body: "" })).status).toBe(400);
    expect((await call("POST", "/submit", { headSha: REVIEWED, event: "APPROVE", body: "" })).status).toBe(201);
    expect((await call("POST", "/submit", { headSha: REVIEWED, event: "MERGE", body: "" })).status).toBe(400);
    expect((await call("DELETE", "/comments/../../x")).status).toBe(404);
    expect(calls.map((c) => c[0])).toEqual([
      "load",
      "comment",
      "edit",
      "delete",
      "reply",
      "resolve",
      "edit review",
      "converse",
      "edit comment",
      "submit",
    ]);
    expect(calls[6]).toEqual(["edit review", "PRR_1", "Changed my mind."]);
    expect(calls[7]).toEqual(["converse", pr, "Thanks!"]);
    expect(calls[8]).toEqual(["edit comment", "IC_1", "Thanks, again!"]);
    expect(calls[9]).toEqual(["submit", pr, REVIEWED, "APPROVE", ""]);
  });
});
