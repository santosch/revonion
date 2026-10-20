import type { LayerId, ReviewAnswers } from "@onion-review/schema";
import { createContext, use } from "react";
import type { ReviewModel } from "./model/review-model";

export type View = LayerId | "summary";

export interface ReviewContextValue {
  model: ReviewModel;
  answers: ReviewAnswers;
  view: View;
  goTo: (view: View) => void;
  answer: (questionId: string, patch: { optionId?: string | undefined; comment?: string | undefined }) => void;
  visit: (groupId: string, state: "skimmed" | "reviewed" | null) => void;
  setLayer: (layer: LayerId, state: "done" | "stopped" | null, note?: string) => void;
  /** Shows a group: switches to `layer` (default: the current group layer), opens it and scrolls to it. */
  openGroup: (groupId: string, layer?: "architecture" | "details") => void;
  /** Shows a question in its layer, opening its group if needed, and scrolls to it. */
  openQuestion: (questionId: string) => void;
  isGroupOpen: (groupId: string) => boolean;
  toggleGroup: (groupId: string) => void;
}

export const ReviewContext = createContext<ReviewContextValue | null>(null);

export function useReview(): ReviewContextValue {
  const value = use(ReviewContext);
  if (!value) throw new Error("useReview must be used inside <OnionReview>");
  return value;
}
