import type { GitHubThread, LineComment, SentComment } from "@revonion/schema";
import type { GitHubStatus } from "../state/useGitHubReview";
import { createContext, use } from "react";

/** A comment as the code views write it; the store fills in id and time for new ones. */
export type LineCommentInput = Omit<LineComment, "id" | "createdAt"> & { id?: string };

/** The reviewer's comments on lines of code, for the code views to show and change. */
export interface CodeComments {
  comments: LineComment[];
  /** Saves the comment and returns its id. */
  save: (comment: LineCommentInput) => string;
  remove: (id: string) => void;
  /** Conversations on GitHub other than the review's own comments, for their lines. */
  threads: GitHubThread[];
  /** Where a comment of the review is on GitHub, and the conversation it started there. */
  onGitHub: (id: string) => { record: SentComment | undefined; thread: GitHubThread | undefined };
  github: GitHubStatus;
}

export const CodeCommentsContext = createContext<CodeComments | null>(null);

/** The comments on code, or null where code can't be commented on (no review around it). */
export const useCodeComments = () => use(CodeCommentsContext);
