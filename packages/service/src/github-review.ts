import { GraphqlResponseError, type graphql } from "@octokit/graphql";
import type {
  CommentDraft,
  GitHubComment,
  GitHubPost,
  GitHubReview,
  GitHubThread,
  HistoryEntry,
  LinesAt,
  Person,
  PostedComment,
  PrRef,
  ReviewEvent,
  ReviewVerdict,
} from "@revonion/schema";
import { REVIEW_VERDICTS } from "@revonion/schema";
import { githubGraphql, prName } from "./github-graphql.ts";
import { listingOf, PR_FIELDS, type PrNode } from "./prs.ts";

// The review on GitHub, as it's written: each comment goes into the reviewer's pending review at
// once (only they see it until it's submitted), the PR's conversations come back with where they
// are in the reviewed code, and the review is submitted from here.
//
// GitHub puts a new comment on the PR's newest commit. A comment goes on its lines when those are
// the same there as in the reviewed commit (the same commit, or the file's content unchanged on
// the new side); otherwise it goes on its file, with the code quoted.

export interface GitHubReviews {
  /** The PR's conversations, placed in the code of `headSha` (the reviewed commit). */
  load(pr: PrRef, headSha: string): Promise<GitHubReview>;
  /** Adds a comment to the pending review (starting one at `headSha` if there is none). */
  comment(pr: PrRef, headSha: string, draft: CommentDraft): Promise<PostedComment>;
  editComment(commentId: string, body: string): Promise<void>;
  deleteComment(commentId: string): Promise<void>;
  /** Answers in a conversation, as part of the pending review. */
  reply(pr: PrRef, headSha: string, threadId: string, body: string): Promise<GitHubComment>;
  resolve(threadId: string, resolved: boolean): Promise<void>;
  /** Submits the pending review (or a review without comments when there is none); its id and page. */
  submit(pr: PrRef, headSha: string, event: ReviewEvent, body: string): Promise<{ id: string; url: string }>;
  /** Changes the text of a review submitted before. */
  editReview(reviewId: string, body: string): Promise<void>;
  /** Changes the text of a comment on the PR as a whole. */
  editPrComment(commentId: string, body: string): Promise<void>;
  /** Comments on the PR as a whole, in its conversation: public at once, not part of a review. */
  commentOnPr(pr: PrRef, body: string): Promise<GitHubPost>;
}

const COMMENT_FIELDS =
  "id body createdAt url state viewerDidAuthor author { login avatarUrl } pullRequestReview { id }";
const AUTHOR = "author { __typename login avatarUrl }";
/** What the PR's conversation shows: comments, and the reviews submitted. */
const CONVERSATION = `
  comments(last: 100) { totalCount nodes { id body createdAt url viewerDidAuthor ${AUTHOR} } }
  submitted: reviews(last: 100, states: [APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED]) {
    totalCount
    nodes { id body state submittedAt url viewerDidAuthor ${AUTHOR} }
  }`;

/** The PR's history: what the timeline has besides what was said. */
const HISTORY = `
  history: timelineItems(last: 100, itemTypes: [
    PULL_REQUEST_COMMIT, PULL_REQUEST_REVIEW, REVIEW_REQUESTED_EVENT, HEAD_REF_FORCE_PUSHED_EVENT,
    READY_FOR_REVIEW_EVENT, CONVERT_TO_DRAFT_EVENT, MERGED_EVENT, CLOSED_EVENT, REOPENED_EVENT
  ]) {
    filteredCount
    nodes {
      __typename
      ... on PullRequestCommit { commit { oid committedDate messageHeadline url author { name user { login avatarUrl } } } }
      ... on PullRequestReview {
        id state submittedAt url viewerDidAuthor body commit { oid } comments { totalCount } author { login avatarUrl }
      }
      ... on ReviewRequestedEvent {
        createdAt actor { login avatarUrl }
        requestedReviewer { __typename ... on User { login avatarUrl } ... on Team { name } ... on Mannequin { login avatarUrl } }
      }
      ... on HeadRefForcePushedEvent { createdAt actor { login avatarUrl } }
      ... on ReadyForReviewEvent { createdAt actor { login avatarUrl } }
      ... on ConvertToDraftEvent { createdAt actor { login avatarUrl } }
      ... on MergedEvent { createdAt actor { login avatarUrl } }
      ... on ClosedEvent { createdAt actor { login avatarUrl } }
      ... on ReopenedEvent { createdAt actor { login avatarUrl } }
    }
  }`;

type PersonNode = { login: string; avatarUrl: string } | null;

export interface HistoryNode {
  __typename: string;
  commit?: {
    oid: string;
    committedDate?: string;
    messageHeadline?: string;
    url?: string;
    author?: { name: string | null; user: PersonNode } | null;
  } | null;
  id?: string;
  state?: string;
  submittedAt?: string | null;
  url?: string;
  viewerDidAuthor?: boolean;
  body?: string;
  comments?: { totalCount: number };
  author?: PersonNode;
  createdAt?: string;
  actor?: PersonNode;
  requestedReviewer?: { __typename: string; login?: string; avatarUrl?: string; name?: string } | null;
}

const personOf = (node: PersonNode | undefined): Person | null =>
  node ? { login: node.login, avatarUrl: node.avatarUrl } : null;

const EVENTS: Record<string, "force-pushed" | "ready" | "draft" | "merged" | "closed" | "reopened"> = {
  HeadRefForcePushedEvent: "force-pushed",
  ReadyForReviewEvent: "ready",
  ConvertToDraftEvent: "draft",
  MergedEvent: "merged",
  ClosedEvent: "closed",
  ReopenedEvent: "reopened",
};

const isVerdict = (state: string | undefined): state is ReviewVerdict =>
  REVIEW_VERDICTS.some((verdict) => verdict === state);

/** The PR's history in order, oldest first; the pending review isn't part of it. */
export function historyOf(nodes: HistoryNode[]): HistoryEntry[] {
  return nodes
    .flatMap((node): HistoryEntry[] => {
      if (node.__typename === "PullRequestCommit" && node.commit) {
        const { oid, committedDate, messageHeadline, url, author } = node.commit;
        const who = personOf(author?.user) ?? { login: author?.name ?? "unknown", avatarUrl: "" };
        return [
          {
            kind: "commit",
            oid,
            at: committedDate ?? "",
            author: who,
            headline: messageHeadline ?? "",
            url: url ?? "",
          },
        ];
      }
      if (node.__typename === "PullRequestReview") {
        if (!isVerdict(node.state) || !node.submittedAt) return [];
        return [
          {
            kind: "review",
            id: node.id ?? "",
            author: personOf(node.author) ?? { login: "ghost", avatarUrl: "" },
            mine: node.viewerDidAuthor ?? false,
            verdict: node.state,
            at: node.submittedAt,
            url: node.url ?? "",
            commit: node.commit?.oid ?? null,
            comments: node.comments?.totalCount ?? 0,
            body: node.body?.trim() ?? "",
          },
        ];
      }
      if (node.__typename === "ReviewRequestedEvent" && node.requestedReviewer) {
        const { requestedReviewer: asked } = node;
        const reviewer =
          asked.__typename === "Team"
            ? { team: asked.name ?? "a team" }
            : { login: asked.login ?? "ghost", avatarUrl: asked.avatarUrl ?? "" };
        return [{ kind: "requested", at: node.createdAt ?? "", by: personOf(node.actor), reviewer }];
      }
      const kind = EVENTS[node.__typename];
      return kind ? [{ kind, at: node.createdAt ?? "", by: personOf(node.actor) }] : [];
    })
    .toSorted((a, b) => a.at.localeCompare(b.at));
}

interface AuthorNode {
  __typename: string;
  login: string;
  avatarUrl: string;
}

interface PostNode {
  id: string;
  body: string;
  createdAt?: string;
  submittedAt?: string;
  url: string;
  viewerDidAuthor: boolean;
  state?: ReviewVerdict;
  author: AuthorNode | null;
}

/** A comment in the conversation, or a submitted review; null for a review that says nothing. */
function postOf(node: PostNode, kind: GitHubPost["kind"]): GitHubPost | null {
  // A review that only carried comments on code says nothing of its own: they show at their lines.
  if (kind === "review" && node.state === "COMMENTED" && !node.body.trim()) return null;
  const author = node.author ?? { __typename: "User", login: "ghost", avatarUrl: "" };
  return {
    kind,
    id: node.id,
    author: {
      login: author.login,
      avatarUrl: author.avatarUrl,
      bot: author.__typename === "Bot" || author.login.endsWith("[bot]"),
    },
    body: node.body,
    createdAt: node.submittedAt ?? node.createdAt ?? "",
    url: node.url,
    mine: node.viewerDidAuthor,
    ...(kind === "review" && node.state ? { verdict: node.state } : {}),
  };
}

/** The PR's conversation in order: its comments and submitted reviews, oldest first. */
export function conversationOf(comments: PostNode[], reviews: PostNode[]): GitHubPost[] {
  return [...comments.map((c) => postOf(c, "comment")), ...reviews.map((r) => postOf(r, "review"))]
    .filter((p): p is GitHubPost => p !== null)
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
}

interface CommentNode {
  id: string;
  body: string;
  createdAt: string;
  url: string;
  state: "PENDING" | "SUBMITTED";
  viewerDidAuthor: boolean;
  author: { login: string; avatarUrl: string } | null;
  originalCommit?: { oid: string } | null;
  pullRequestReview?: { id: string } | null;
}

interface ThreadNode {
  id: string;
  path: string;
  originalLine: number | null;
  originalStartLine: number | null;
  diffSide: "LEFT" | "RIGHT";
  subjectType: "LINE" | "FILE";
  isOutdated: boolean;
  isResolved: boolean;
  viewerCanReply: boolean;
  viewerCanResolve: boolean;
  viewerCanUnresolve: boolean;
  comments: { nodes: CommentNode[] };
}

interface ReviewPage {
  viewer: { login: string; avatarUrl: string };
  repository: {
    pullRequest:
      | (Partial<PrNode> & {
          reviews: { nodes: { id: string; body: string }[] };
          reviewThreads: { nodes: ThreadNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
          /** Only on the first page. */
          comments?: { totalCount: number; nodes: PostNode[] };
          submitted?: { totalCount: number; nodes: PostNode[] };
          history?: { filteredCount: number; nodes: HistoryNode[] };
        })
      | null;
  };
}

const commentOf = (node: CommentNode): GitHubComment => ({
  id: node.id,
  author: node.author ?? { login: "ghost", avatarUrl: "" },
  body: node.body,
  createdAt: node.createdAt,
  url: node.url,
  pending: node.state === "PENDING",
  mine: node.viewerDidAuthor,
  ...(node.pullRequestReview ? { reviewId: node.pullRequestReview.id } : {}),
});

/** The PR's node id and head commit now, and the signed-in user's pending review on it. */
interface PullRequestNow {
  id: string;
  headRefOid: string;
  pending: string | null;
}

/** GitHub refused what was asked (as opposed to failing to answer). */
const refused = (error: unknown) => error instanceof GraphqlResponseError;

export function githubReviews(token: string, client?: typeof graphql): GitHubReviews {
  const github = githubGraphql(token, client);

  // One pending review per person and PR: comments that arrive together mustn't both start one.
  const starting = new Map<string, Promise<PullRequestNow & { pending: string }>>();

  /** The PR's id and head commit, and the signed-in user's pending review on it, in one request. */
  async function now(pr: PrRef): Promise<PullRequestNow> {
    const result = await github.query<{
      repository: {
        pullRequest: { id: string; headRefOid: string; reviews: { nodes: { id: string }[] } } | null;
      };
    }>(
      pr,
      `query($owner: String!, $repo: String!, $number: Int!) {
        repository(owner: $owner, name: $repo) {
          pullRequest(number: $number) { id headRefOid reviews(states: PENDING, first: 1) { nodes { id } } }
        }
      }`
    );
    const found = result.repository.pullRequest;
    if (!found) throw new Error(`${prName(pr)} isn't on GitHub (or this token can't see it).`);
    return { id: found.id, headRefOid: found.headRefOid, pending: found.reviews.nodes[0]?.id ?? null };
  }

  /** The PR now, with the id of the pending review, started at `headSha` when there is none. */
  function withPending(pr: PrRef, headSha: string): Promise<PullRequestNow & { pending: string }> {
    const key = prName(pr);
    const running = starting.get(key);
    if (running) return running;
    const start = (async () => {
      const current = await now(pr);
      if (current.pending) return { ...current, pending: current.pending };
      const result = await github.request<{ addPullRequestReview: { pullRequestReview: { id: string } } }>(
        `mutation($pr: ID!, $commit: GitObjectID!) {
          addPullRequestReview(input: { pullRequestId: $pr, commitOID: $commit }) { pullRequestReview { id } }
        }`,
        { pr: current.id, commit: headSha }
      );
      return { ...current, pending: result.addPullRequestReview.pullRequestReview.id };
    })().finally(() => starting.delete(key));
    starting.set(key, start);
    return start;
  }

  async function addThread(
    review: string,
    draft: CommentDraft,
    onLines: boolean
  ): Promise<{ commentId: string; threadId: string; url: string }> {
    const side = draft.side === "old" ? "LEFT" : "RIGHT";
    const range = draft.startLine !== draft.endLine;
    const result = await github.request<{
      addPullRequestReviewThread: { thread: { id: string; comments: { nodes: { id: string; url: string }[] } } };
    }>(
      `mutation($input: AddPullRequestReviewThreadInput!) {
        addPullRequestReviewThread(input: $input) { thread { id comments(first: 1) { nodes { id url } } } }
      }`,
      {
        input: onLines
          ? {
              pullRequestReviewId: review,
              path: draft.path,
              body: draft.body,
              subjectType: "LINE",
              side,
              line: draft.endLine,
              ...(range ? { startLine: draft.startLine, startSide: side } : {}),
            }
          : { pullRequestReviewId: review, path: draft.path, body: draft.fileBody, subjectType: "FILE" },
      }
    );
    const { thread } = result.addPullRequestReviewThread;
    const first = thread.comments.nodes[0];
    if (!first) throw new Error(`GitHub started a conversation on ${draft.path} without the comment.`);
    return { commentId: first.id, threadId: thread.id, url: first.url };
  }

  /** Whether lines of the reviewed commit are the same lines at the PR's newest commit. */
  async function linesHold(pr: PrRef, headSha: string, headRefOid: string, draft: CommentDraft): Promise<boolean> {
    if (headRefOid === headSha) return true;
    // The old side is the code the PR started from, which moves when the base branch is merged in.
    if (draft.side === "old") return false;
    const [differs] = await github.blobsDiffer(pr, [{ from: headSha, to: headRefOid, path: draft.path }]);
    return !differs;
  }

  /** Where each thread is in the code of `headSha`. */
  async function place(pr: PrRef, headSha: string, threads: ThreadNode[]): Promise<(LinesAt | "file" | null)[]> {
    const lines = (t: ThreadNode): LinesAt | null =>
      t.originalLine === null
        ? null
        : {
            side: t.diffSide === "LEFT" ? "old" : "new",
            startLine: t.originalStartLine ?? t.originalLine,
            endLine: t.originalLine,
          };
    const commitOf = (t: ThreadNode) => t.comments.nodes[0]?.originalCommit?.oid;
    // New-side lines written on another commit hold where the file is the same as at the review.
    const elsewhere = threads.filter(
      (t) => t.subjectType === "LINE" && t.diffSide === "RIGHT" && commitOf(t) && commitOf(t) !== headSha
    );
    const differ = await github.blobsDiffer(
      pr,
      elsewhere.map((t) => ({ from: commitOf(t)!, to: headSha, path: t.path }))
    );
    const same = new Set(elsewhere.filter((_, i) => !differ[i]));
    return threads.map((t) => {
      if (t.subjectType === "FILE") return "file";
      return commitOf(t) === headSha || same.has(t) ? lines(t) : null;
    });
  }

  return {
    async load(pr, headSha) {
      const threads: ThreadNode[] = [];
      let first: ReviewPage | undefined;
      let after: string | null = null;
      do {
        const page: ReviewPage = await github.query<ReviewPage>(
          pr,
          `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
            viewer { login avatarUrl }
            repository(owner: $owner, name: $repo) {
              pullRequest(number: $number) {
                reviews(states: PENDING, first: 1) { nodes { id body } }
                ${after === null ? `${CONVERSATION} ${HISTORY} ${PR_FIELDS}` : ""}
                reviewThreads(first: 50, after: $after) {
                  nodes {
                    id path originalLine originalStartLine diffSide subjectType isOutdated isResolved
                    viewerCanReply viewerCanResolve viewerCanUnresolve
                    comments(first: 100) { nodes { ${COMMENT_FIELDS} originalCommit { oid } } }
                  }
                  pageInfo { hasNextPage endCursor }
                }
              }
            }
          }`,
          { after }
        );
        const found = page.repository.pullRequest;
        if (!found) throw new Error(`${prName(pr)} isn't on GitHub (or this token can't see it).`);
        first ??= page;
        threads.push(...found.reviewThreads.nodes);
        after = found.reviewThreads.pageInfo.hasNextPage ? found.reviewThreads.pageInfo.endCursor : null;
      } while (after);

      const places = await place(pr, headSha, threads);
      const opening = first.repository.pullRequest!;
      return {
        viewer: first.viewer,
        pending: opening.reviews.nodes[0] ?? null,
        conversation: conversationOf(opening.comments?.nodes ?? [], opening.submitted?.nodes ?? []),
        // The PR as the lists show it: author, reviewers, checks, whether it merges.
        ...(opening.number !== undefined ? { pr: listingOf(opening as PrNode, first.viewer.login) } : {}),
        conversationOmitted: [opening.comments, opening.submitted].reduce(
          (n, list) => n + (list ? list.totalCount - list.nodes.length : 0),
          0
        ),
        ...(opening.history
          ? {
              history: historyOf(opening.history.nodes),
              historyOmitted: opening.history.filteredCount - opening.history.nodes.length,
            }
          : {}),
        threads: threads.map((t, i): GitHubThread => ({
          id: t.id,
          path: t.path,
          at: places[i]!,
          resolved: t.isResolved,
          outdated: t.isOutdated,
          canReply: t.viewerCanReply,
          canResolve: t.isResolved ? t.viewerCanUnresolve : t.viewerCanResolve,
          comments: t.comments.nodes.map(commentOf),
        })),
      };
    },

    async comment(pr, headSha, draft) {
      const { pending: review, headRefOid } = await withPending(pr, headSha);
      if (draft.inDiff && (await linesHold(pr, headSha, headRefOid, draft))) {
        try {
          return { placement: "line", ...(await addThread(review, draft, true)) };
        } catch (error) {
          // GitHub can't find the lines in its diff: the comment goes on the file instead.
          if (!refused(error)) throw error;
        }
      }
      try {
        return { placement: "file", ...(await addThread(review, draft, false)) };
      } catch (error) {
        if (!refused(error)) throw error;
        return { placement: "none" };
      }
    },

    async editComment(commentId, body) {
      await github.request(
        `mutation($id: ID!, $body: String!) {
          updatePullRequestReviewComment(input: { pullRequestReviewCommentId: $id, body: $body }) { clientMutationId }
        }`,
        { id: commentId, body }
      );
    },

    async deleteComment(commentId) {
      await github.request(
        `mutation($id: ID!) { deletePullRequestReviewComment(input: { id: $id }) { clientMutationId } }`,
        { id: commentId }
      );
    },

    async reply(pr, headSha, threadId, body) {
      const { pending: review } = await withPending(pr, headSha);
      const result = await github.request<{ addPullRequestReviewThreadReply: { comment: CommentNode } }>(
        `mutation($thread: ID!, $review: ID!, $body: String!) {
          addPullRequestReviewThreadReply(
            input: { pullRequestReviewThreadId: $thread, pullRequestReviewId: $review, body: $body }
          ) { comment { ${COMMENT_FIELDS} } }
        }`,
        { thread: threadId, review, body }
      );
      return commentOf(result.addPullRequestReviewThreadReply.comment);
    },

    async resolve(threadId, resolved) {
      const name = resolved ? "resolveReviewThread" : "unresolveReviewThread";
      await github.request(`mutation($id: ID!) { ${name}(input: { threadId: $id }) { clientMutationId } }`, {
        id: threadId,
      });
    },

    async editReview(reviewId, body) {
      await github.request(
        `mutation($id: ID!, $body: String!) {
          updatePullRequestReview(input: { pullRequestReviewId: $id, body: $body }) { clientMutationId }
        }`,
        { id: reviewId, body }
      );
    },

    async editPrComment(commentId, body) {
      await github.request(
        `mutation($id: ID!, $body: String!) {
          updateIssueComment(input: { id: $id, body: $body }) { clientMutationId }
        }`,
        { id: commentId, body }
      );
    },

    async commentOnPr(pr, body) {
      const { id } = await now(pr);
      const result = await github.request<{ addComment: { commentEdge: { node: PostNode } } }>(
        `mutation($subject: ID!, $body: String!) {
          addComment(input: { subjectId: $subject, body: $body }) {
            commentEdge { node { id body createdAt url viewerDidAuthor ${AUTHOR} } }
          }
        }`,
        { subject: id, body }
      );
      return postOf(result.addComment.commentEdge.node, "comment")!;
    },

    async submit(pr, headSha, event, body) {
      const { id, pending } = await now(pr);
      if (pending) {
        const result = await github.request<{
          submitPullRequestReview: { pullRequestReview: { id: string; url: string } };
        }>(
          `mutation($id: ID!, $event: PullRequestReviewEvent!, $body: String) {
            submitPullRequestReview(input: { pullRequestReviewId: $id, event: $event, body: $body }) {
              pullRequestReview { id url }
            }
          }`,
          { id: pending, event, body }
        );
        return result.submitPullRequestReview.pullRequestReview;
      }
      const result = await github.request<{ addPullRequestReview: { pullRequestReview: { id: string; url: string } } }>(
        `mutation($pr: ID!, $commit: GitObjectID!, $event: PullRequestReviewEvent!, $body: String) {
          addPullRequestReview(input: { pullRequestId: $pr, commitOID: $commit, event: $event, body: $body }) {
            pullRequestReview { id url }
          }
        }`,
        { pr: id, commit: headSha, event, body }
      );
      return result.addPullRequestReview.pullRequestReview;
    },
  };
}
