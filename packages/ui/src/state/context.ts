import type { GitHubThread, Question, ReviewAnswers, SentComment } from "@revonion/schema";
import { createContext, use } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import type { LineCommentInput } from "../code/comments";
import type { Step } from "../model/path";
import type { DiffMode, DiffOptions } from "../model/preferences";
import type { ReviewPane } from "../settings/review-panes";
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
  /**
   * Goes to the page with the code of these lines; their file opens there, and the element with
   * `id` (a comment, a warning) scrolls into view. With `groupId`, the page is that group's code page
   * (or its page), wherever the lines are.
   */
  goToLines: (at: { path: string; side: "old" | "new"; startLine: number }, id?: string, groupId?: string) => void;
  /** Where `goToLines` leads, until the page shows it. */
  target: { path: string; id?: string } | null;
  clearTarget: () => void;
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
  /** Conversations on GitHub other than the review's own comments, for the lines of code they are on. */
  lineThreads: GitHubThread[];
  /** Where a comment on lines is on GitHub, and the conversation it started there. */
  onGitHub: (lineCommentId: string) => { record: SentComment | undefined; thread: GitHubThread | undefined };
  /** Saves a comment on lines and returns its id. */
  saveLineComment: (comment: LineCommentInput) => string;
  removeLineComment: (id: string) => void;
  /** The review on GitHub: the PR's conversations, the pending review, and submitting it. */
  github: GitHubStatus;
  /** Sets the reviewer's own words on the PR as a whole, for the review's text. */
  setSummary: (text: string) => void;
  /** Records what the reviewer did with a warning; null opens it again. */
  respondToWarning: (
    warningId: string,
    response: { state: "dismissed" } | { state: "commented"; lineCommentId: string } | null
  ) => void;

  /** A new round for the commits that came in since this one, if the host can make one. */
  newRound: NewRound | undefined;

  diffMode: DiffMode;
  setDiffMode: (mode: DiffMode) => void;
  diffOptions: DiffOptions;
  setDiffOptions: (options: DiffOptions) => void;
  /** The review's own settings window, open at a section; null while closed or the host's is used. */
  settingsShown: ReviewPane | null;
  /** Opens the settings at a section (the host's, where it has them), null closes the review's own. */
  openSettings: (pane: ReviewPane | null) => void;
}

/**
 * The review's state as a store: a component takes the part it shows (`useReview`) and renders
 * again only when that part changes, not on every change of the review (a keystroke in a comment,
 * a move to another page). The actions are stable: taking one never renders anything again.
 */
export type ReviewStore = StoreApi<ReviewContextValue>;

export const ReviewContext = createContext<ReviewStore | null>(null);

/**
 * A part of the review's state. A selector that builds a new object or array each time needs
 * `useShallow` around it, or the component renders on every change.
 */
export function useReview<T>(select: (state: ReviewContextValue) => T): T {
  const store = use(ReviewContext);
  if (!store) throw new Error("useReview must be used inside <Revonion>");
  return useStore(store, select);
}

const NO_REVIEW: ReviewStore = createStore<ReviewContextValue>(() => ({}) as ReviewContextValue);

/** Like `useReview`, for code that also shows outside a review (a snippet on its own): undefined there. */
export function useMaybeReview<T>(select: (state: ReviewContextValue) => T): T | undefined {
  const store = use(ReviewContext);
  return useStore(store ?? NO_REVIEW, (state) => (store ? select(state) : undefined));
}

/** The review's store itself, to read its latest state in an event handler without rendering for it. */
export function useReviewStore(): ReviewStore | null {
  return use(ReviewContext);
}
