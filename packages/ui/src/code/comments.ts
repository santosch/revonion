import type { LineComment } from "@onion-review/schema";
import { createContext, use } from "react";

/** A comment as the code views write it; the store fills in id and time for new ones. */
export type LineCommentInput = Omit<LineComment, "id" | "createdAt" | "postedUrl"> & { id?: string };

/** The reviewer's comments on lines of code, for the code views to show and change. */
export interface CodeComments {
  comments: LineComment[];
  /** Saves the comment and returns its id. */
  save: (comment: LineCommentInput) => string;
  remove: (id: string) => void;
}

export const CodeCommentsContext = createContext<CodeComments | null>(null);

/** The comments on code, or null where code can't be commented on (no review around it). */
export const useCodeComments = () => use(CodeCommentsContext);
