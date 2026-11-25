import { isWritingStyle, WRITING_STYLES, type PrRef, type WritingStyle } from "./common.ts";

// What the local server (revonion serve) and the app exchange besides bundles and answers.

/** A review kept on this machine, as a list shows it. */
export interface ReviewSummary {
  pr: PrRef & { title: string; url: string; author: string; isDraft: boolean };
  round: number;
  headSha: string;
  generatedAt: string;
  model?: string;
  groups: number;
  questions: number;
  /** Decisions answered in this round so far. */
  answered: number;
}

/** Where a review is generated: on this machine, or in GitHub Actions. */
export const RUNNERS = ["local", "github-actions"] as const;
export type Runner = (typeof RUNNERS)[number];

export const isRunner = (value: unknown): value is Runner => RUNNERS.some((runner) => runner === value);

/** The coding agent that runs the AI analysis on this machine: the user's own, signed in as they are. */
export const AGENTS = ["claude-code", "codex"] as const;
export type Agent = (typeof AGENTS)[number];

export const isAgent = (value: unknown): value is Agent => AGENTS.some((agent) => agent === value);

/** How the AI analysis runs; what isn't set takes revonion's default. */
export interface AnalysisSettings {
  /** The agent for analyses on this machine (default: Claude Code). */
  agent?: Agent;
  /** The model (default: the agent's). */
  model?: string;
  /** The cost limit in dollars. */
  maxCostUsd?: number;
  style?: WritingStyle;
}

/** Settings from a request, or a reason why they aren't valid. */
export function parseAnalysisSettings(body: Record<string, unknown>): AnalysisSettings | string {
  const { agent, model, maxCostUsd, style } = body;
  if (agent !== undefined && !isAgent(agent)) return `agent must be one of ${AGENTS.join(", ")}`;
  if (model !== undefined && (typeof model !== "string" || !model.trim())) return "model must be a model name";
  if (maxCostUsd !== undefined && !(typeof maxCostUsd === "number" && maxCostUsd > 0)) {
    return "maxCostUsd must be an amount in dollars";
  }
  if (style !== undefined && !isWritingStyle(style)) return `style must be one of ${WRITING_STYLES.join(", ")}`;
  return {
    ...(isAgent(agent) ? { agent } : {}),
    ...(typeof model === "string" ? { model } : {}),
    ...(typeof maxCostUsd === "number" ? { maxCostUsd } : {}),
    ...(isWritingStyle(style) ? { style } : {}),
  };
}

/** A review being (or having been) generated, with its log. */
export interface Generation {
  id: string;
  pr: PrRef;
  runner: Runner;
  ai: boolean;
  state: "running" | "done" | "failed" | "cancelled";
  /** What happened, in order; the error that ended a failed one is marked. */
  log: { at: string; message: string; error?: true }[];
  startedAt: string;
  finishedAt?: string;
  /** The round it made. */
  round?: number;
  /** What the analysis cost, as estimated. */
  costUsd?: number;
  error?: string;
}

/** Someone on GitHub. */
export interface Person {
  login: string;
  avatarUrl: string;
}

/** Where Revonion's GitHub token comes from: an environment variable, or the GitHub CLI's sign-in. */
export type TokenSource = "GITHUB_TOKEN" | "GH_TOKEN" | "gh";

/** Who Revonion acts as on GitHub, and where it keeps its things. */
export interface Profile {
  /** The GitHub account; null when there's no token or GitHub can't be asked (`error` says why). */
  github: (Person & { name: string | null; url: string }) | null;
  error?: string;
  token: TokenSource;
  /** Where the reviews are kept. */
  storage: string;
  version: string;
}

/** A commit of Revonion's repository, as the updates list what's new. */
export interface RevonionCommit {
  sha: string;
  /** Its message's first line. */
  title: string;
  date: string;
  url: string;
}

/**
 * Whether a newer Revonion is out than the one running. A checkout of the repository compares its
 * commit with the newest on GitHub's main branch; the npm package compares its version with npm's
 * latest.
 */
export interface UpdateStatus {
  install: "checkout" | "package";
  /** What runs: the package's version, or the checkout's commit when the server started. */
  current: { version: string; commit?: string; date?: string };
  /** The newest there is: npm's latest version, or main's newest commit; null when it couldn't be asked. */
  latest: { version?: string; commit?: string; date?: string; url: string } | null;
  /** Whether a newer one is out; null when it can't be told (e.g. the checkout's commit isn't on GitHub). */
  available: boolean | null;
  /** For a checkout: how many commits on main it doesn't have, and the newest of them, newest first. */
  behind?: number;
  changes?: RevonionCommit[];
  /** Where the checkout is, for its update commands. */
  where?: string;
  /** The commands that update it, to run in a terminal (in `where` for a checkout). */
  steps: string[];
  checkedAt: string;
  /** Why it couldn't be checked, or what keeps it from telling. */
  error?: string;
}

/** Where a reviewer stands on a PR: asked (and not yet answered), or their latest review. */
export type ReviewerState = "requested" | "approved" | "changes-requested" | "commented" | "dismissed";

export interface Reviewer {
  /** A person, or a team (then without an avatar). */
  who: Person | { team: string };
  state: ReviewerState;
}

/** An open PR to start a review for. */
export interface PrListing extends PrRef {
  title: string;
  url: string;
  author: Person;
  isDraft: boolean;
  createdAt: string;
  updatedAt: string;
  /** The PR's newest commit. */
  headSha: string;
  changedFiles: number;
  additions: number;
  deletions: number;
  /** Whether it merges cleanly ("unknown" while GitHub is still working it out). */
  mergeable: "mergeable" | "conflicting" | "unknown";
  /** The combined state of its CI checks on the newest commit; null without any. */
  checks: "success" | "failure" | "pending" | null;
  reviewers: Reviewer[];
  /** Whether it's still open; the lists hold open PRs only, other reviews' PRs may be done. */
  state?: "open" | "merged" | "closed";
  /** When the user's review was last asked for, if it was. */
  reviewRequestedAt?: string;
}

export interface PrLists {
  /** Who is signed in to GitHub. */
  viewer: Person & { name?: string };
  /** PRs that ask for the user's review. */
  reviewRequested: PrListing[];
  /** The user's own open PRs. */
  mine: PrListing[];
  /** The PRs of the other reviews on this machine (in neither list), as far as GitHub shows them. */
  others?: PrListing[];
}

/** A comment in a conversation on a PR's code on GitHub. */
export interface GitHubComment {
  id: string;
  author: Person;
  /** Markdown. */
  body: string;
  createdAt: string;
  url: string;
  /** Part of the signed-in user's review that isn't submitted yet: only they see it. */
  pending: boolean;
  /** Written by the signed-in user. */
  mine: boolean;
  /** The review it's part of. */
  reviewId?: string;
}

/** Lines of one side of a file at the reviewed commit. */
export interface LinesAt {
  side: "old" | "new";
  startLine: number;
  endLine: number;
}

/** A conversation on a PR's code on GitHub (a review thread). */
export interface GitHubThread {
  id: string;
  path: string;
  /**
   * Where it is in the code of the reviewed commit: on lines, on the file as a whole, or null when
   * its lines can't be found there (they changed since).
   */
  at: LinesAt | "file" | null;
  resolved: boolean;
  /** Its lines changed after it was written. */
  outdated: boolean;
  canReply: boolean;
  canResolve: boolean;
  comments: GitHubComment[];
}

/** How a submitted review ended: GitHub's states, without "pending". */
export const REVIEW_VERDICTS = ["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED"] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

/**
 * Something said on the PR as a whole, not on its code: a comment in its conversation, or a
 * submitted review with its verdict and text.
 */
export interface GitHubPost {
  kind: "comment" | "review";
  id: string;
  author: Person & {
    /** An app or bot account (a review bot, CI), not a person. */
    bot: boolean;
  };
  /** Markdown; empty for a review that only has a verdict. */
  body: string;
  createdAt: string;
  url: string;
  /** Written by the signed-in user. */
  mine: boolean;
  /** Reviews only: how it ended. */
  verdict?: ReviewVerdict;
}

/**
 * What happened to a PR on its way through review, without what was said: reviews (with how many
 * comments they carry), commits, who was asked to review, force pushes, and changes of its state.
 */
export type HistoryEntry =
  | {
      kind: "review";
      id: string;
      author: Person;
      /** Submitted by the signed-in user. */
      mine: boolean;
      verdict: ReviewVerdict;
      at: string;
      url: string;
      /** The commit it was given on. */
      commit: string | null;
      /** Its comments on code. */
      comments: number;
      /** Its own text (Markdown), empty when it has only a verdict or comments on code. */
      body: string;
    }
  | {
      kind: "commit";
      oid: string;
      at: string;
      author: Person;
      /** The first line of its message. */
      headline: string;
      url: string;
    }
  | { kind: "requested"; at: string; by: Person | null; reviewer: Person | { team: string } }
  | { kind: "force-pushed"; at: string; by: Person | null }
  | { kind: "ready" | "draft" | "merged" | "closed" | "reopened"; at: string; by: Person | null };

/** A PR's review conversations on GitHub, as the signed-in user sees them. */
export interface GitHubReview {
  viewer: Person;
  /** The signed-in user's review that isn't submitted yet (GitHub's "pending" review). */
  pending: { id: string; body: string } | null;
  threads: GitHubThread[];
  /** What was said on the PR as a whole, oldest first. */
  conversation?: GitHubPost[];
  /** The PR as GitHub lists it now: author, reviewers, checks, whether it merges, its state. */
  pr?: PrListing;
  /** How many older comments and reviews the conversation leaves out (it has the newest). */
  conversationOmitted?: number;
  /** Its history, oldest first (the newest entries). */
  history?: HistoryEntry[];
  /** How many older entries the history leaves out. */
  historyOmitted?: number;
}

/** A comment of the review on its way to GitHub. */
export interface CommentDraft {
  path: string;
  side: "old" | "new";
  startLine: number;
  endLine: number;
  /** Its lines are within the PR's diff (only those can carry a comment on lines). */
  inDiff: boolean;
  /** What it says on its lines. */
  body: string;
  /** What it says on its file as a whole, with the code quoted, when it can't go on its lines. */
  fileBody: string;
}

/**
 * Where a comment went: on its lines, or on its file (when its lines changed since the reviewed
 * commit or lie outside the diff); "none" when GitHub has no place for it in the PR's files.
 */
export type PostedComment =
  | { placement: "line" | "file"; commentId: string; threadId: string; url: string }
  | { placement: "none" };

/** How a review is submitted: as comments, approving, or asking for changes. */
export const REVIEW_EVENTS = ["COMMENT", "APPROVE", "REQUEST_CHANGES"] as const;
export type ReviewEvent = (typeof REVIEW_EVENTS)[number];
export const isReviewEvent = (value: unknown): value is ReviewEvent => REVIEW_EVENTS.some((e) => e === value);
