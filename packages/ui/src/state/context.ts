import type { LayerId, Question, ReviewAnswers } from "@onion-review/schema";
import { createContext, use } from "react";
import type { Step } from "../model/path";
import type { DiffMode } from "../model/preferences";
import type { ReviewModel } from "../model/review-model";

/** Where the reviewer is: a step of the path, and which of its decisions is showing. */
export interface Position {
  index: number;
  card: number;
  /** Which way the last move went: forward (1) or back (-1). Animations follow it. */
  direction: 1 | -1;
}

export interface ReviewContextValue {
  model: ReviewModel;
  answers: ReviewAnswers;
  path: Step[];
  position: Position;
  step: Step;
  /** The decisions on the current page, and the one showing. */
  decisions: Question[];
  currentDecision: Question | undefined;

  go: (index: number, card?: number) => void;
  /** The next decision on this page, else the next page. Passing a checkpoint finishes its layer. */
  next: () => void;
  previous: () => void;
  goToGroup: (groupId: string, layer: "architecture" | "details") => void;
  goToQuestion: (questionId: string) => void;
  goToLayer: (layer: LayerId | "summary") => void;

  answer: (questionId: string, patch: { optionId?: string | undefined; comment?: string | undefined }) => void;
  visit: (groupId: string, state: "skimmed" | "reviewed" | null) => void;
  setLayer: (layer: LayerId, state: "done" | "stopped" | null, note?: string) => void;

  diffMode: DiffMode;
  setDiffMode: (mode: DiffMode) => void;
  helpOpen: boolean;
  setHelpOpen: (open: boolean) => void;
}

export const ReviewContext = createContext<ReviewContextValue | null>(null);

export function useReview(): ReviewContextValue {
  const value = use(ReviewContext);
  if (!value) throw new Error("useReview must be used inside <OnionReview>");
  return value;
}
