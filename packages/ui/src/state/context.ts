import type { Question, ReviewAnswers } from "@revonion/schema";
import { createContext, use } from "react";
import type { Step } from "../model/path";
import type { DiffMode } from "../model/preferences";
import type { ReviewModel } from "../model/review-model";
import type { SeenState } from "../model/viewed";
import type { GitHubStatus } from "./useGitHubReview";

/**
 * Syncing viewed files with GitHub: not offered by the host, working, or failing (and why). Files
 * that changed after the reviewed commit stay unticked (`changedSince`).
 */
export type SyncStatus =
  | { state: "off" }
  | { state: "ok"; changedSince: string[] }
  | { state: "failed"; error: string; changedSince: string[] };

/** Something to point out on the page it's on: the element with `data-rv-id={id}`, in `path` if it's code. */
export interface Reveal {
  id: string;
  path?: string;
  /** Where it is on GitHub, if the review doesn't show it. */
  url?: string;
}

/**
 * Making a new round of the review, for the commits that came in since this one: the host does
 * it (generates the round, then opens it in place of this one); the review starts it and shows how
 * it goes.
 */
export interface NewRound {
  state: { kind: "idle" } | { kind: "running"; step?: string } | { kind: "failed"; error: string };
  start: () => void;
}

/** Where the reviewer is: a step of the path, and which way the last move went. */
export interface Position {
  index: number;
  /** Forward (1) or back (-1). Animations follow it. */
  direction: 1 | -1;
}

export interface ReviewContextValue {
  model: ReviewModel;
  answers: ReviewAnswers;
  path: Step[];
  position: Position;
  step: Step;
  /** The decision asked on the current page, if it is a decision page. */
  decision: Question | undefined;

  go: (index: number) => void;
  next: () => void;
  previous: () => void;
  goToGroup: (groupId: string) => void;
  goToQuestion: (questionId: string) => void;
  goToSummary: () => void;
  /** What the current page can mark as seen, and how; undefined where there's no group. */
  seenHere: { groupIds: string[]; state: "reviewed" | "skimmed" } | undefined;
  /** Marks `seenHere` and goes on. Seen is always the reviewer's own action, never just moving on. */
  markSeenAndNext: () => void;
  /** Stops the review here, with what has to change first, and goes to the submit page. */
  stop: (note?: string) => void;
  resume: () => void;

  answer: (questionId: string, patch: { optionId?: string | undefined; comment?: string | undefined }) => void;
  visit: (groupId: string, state: "skimmed" | "reviewed" | null) => void;
  /** Whether a group counts as seen, and how: marked here, or all its files viewed on GitHub. */
  seen: (groupId: string) => SeenState | undefined;
  sync: SyncStatus;
  /**
   * Answers that aren't saved: why, and whether the browser keeps them meanwhile (saving is tried
   * again until it works); null when everything is saved.
   */
  unsaved: { error: string; kept: boolean } | null;
  /** The review on GitHub: the PR's conversations, the pending review, and submitting it. */
  github: GitHubStatus;
  /** Sets the reviewer's own words on the PR as a whole, for the review's text. */
  setSummary: (text: string) => void;
  /** Records what the reviewer did with a warning; null opens it again. */
  respondToWarning: (
    warningId: string,
    response: { state: "dismissed" } | { state: "commented"; lineCommentId: string } | null
  ) => void;

  /**
   * Goes to where something from GitHub shows in the review and points it out: a post of the PR's
   * conversation (on the big picture), or a conversation on its code.
   */
  reveal: (target: { post: string; url: string } | { thread: string }) => void;
  /** What is being revealed: the element marked with its id, in its file. */
  revealing: Reveal | null;
  /** The element was found (or wasn't): revealing is over. */
  revealed: () => void;
  /** A new round for the commits that came in since this one, if the host can make one. */
  newRound: NewRound | undefined;

  diffMode: DiffMode;
  setDiffMode: (mode: DiffMode) => void;
  /** Whether the review switches the diff view itself (in its top bar); not when the host keeps it. */
  diffModeHere: boolean;
  helpOpen: boolean;
  setHelpOpen: (open: boolean) => void;
}

export const ReviewContext = createContext<ReviewContextValue | null>(null);

export function useReview(): ReviewContextValue {
  const value = use(ReviewContext);
  if (!value) throw new Error("useReview must be used inside <Revonion>");
  return value;
}
