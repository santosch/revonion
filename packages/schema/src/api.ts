import type { PrRef } from "./common.ts";

// What the local server (onion-review serve) and the app exchange besides bundles and answers.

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

/** A review being (or having been) generated, with its log. */
export interface Generation {
  id: string;
  pr: PrRef;
  runner: Runner;
  ai: boolean;
  state: "running" | "done" | "failed";
  log: { at: string; message: string }[];
  startedAt: string;
  finishedAt?: string;
  /** The round it made. */
  round?: number;
  /** What the analysis cost, as estimated. */
  costUsd?: number;
  error?: string;
}

/** An open PR to start a review for. */
export interface PrListing extends PrRef {
  title: string;
  url: string;
  author: string;
  isDraft: boolean;
  updatedAt: string;
  /** The PR's newest commit. */
  headSha: string;
}

export interface PrLists {
  /** PRs that ask for the user's review. */
  reviewRequested: PrListing[];
  /** The user's own open PRs. */
  mine: PrListing[];
}
