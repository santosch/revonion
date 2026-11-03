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

/** How the AI analysis runs; what isn't set takes revonion's default. */
export interface AnalysisSettings {
  model?: string;
  /** The cost limit in dollars. */
  maxCostUsd?: number;
  style?: WritingStyle;
}

/** Settings from a request, or a reason why they aren't valid. */
export function parseAnalysisSettings(body: Record<string, unknown>): AnalysisSettings | string {
  const { model, maxCostUsd, style } = body;
  if (model !== undefined && (typeof model !== "string" || !model.trim())) return "model must be a model name";
  if (maxCostUsd !== undefined && !(typeof maxCostUsd === "number" && maxCostUsd > 0)) {
    return "maxCostUsd must be an amount in dollars";
  }
  if (style !== undefined && !isWritingStyle(style)) return `style must be one of ${WRITING_STYLES.join(", ")}`;
  return {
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
  log: { at: string; message: string }[];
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
}
