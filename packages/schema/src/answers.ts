import { z } from "zod";
import { REVIEW_EVENTS } from "./api.ts";
import { Id, PrRef, SCHEMA_VERSION, WebUrl } from "./common.ts";

/** A human's answer to one question. Kept separate from the read-only bundle. */
export const Answer = z.object({
  questionId: Id,
  optionId: Id.optional(),
  comment: z.string().optional(),
  answeredAt: z.iso.datetime(),
});
export type Answer = z.infer<typeof Answer>;

export const GroupVisit = z.object({
  groupId: Id,
  state: z.enum(["skimmed", "reviewed"]),
  at: z.iso.datetime(),
});
export type GroupVisit = z.infer<typeof GroupVisit>;

/** The reviewer stopped the review: the approach needs another look before going deeper. */
export const ReviewStop = z.object({
  /** Where, as the breadcrumbs name the page, e.g. "Release › CDK stack › Details". */
  where: z.string(),
  /** What has to change first. */
  note: z.string().optional(),
  at: z.iso.datetime(),
});
export type ReviewStop = z.infer<typeof ReviewStop>;

/** The reviewer's comment on lines of code, like a GitHub review comment. */
export const LineComment = z
  .object({
    id: Id,
    path: z.string().min(1),
    /** The old code (the base) or the new code (the head). */
    side: z.enum(["old", "new"]),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
    /** Markdown. A ```suggestion block proposes replacement lines, as on GitHub. */
    body: z.string(),
    createdAt: z.iso.datetime(),
  })
  .refine((c) => c.endLine >= c.startLine, { message: "endLine must not be before startLine", path: ["endLine"] });
export type LineComment = z.infer<typeof LineComment>;

/** What the reviewer did with a warning; a warning without one is open. */
export const WarningResponse = z.object({
  warningId: Id,
  state: z.enum(["dismissed", "commented"]),
  /** The line comment it became. */
  lineCommentId: Id.optional(),
  at: z.iso.datetime(),
});
export type WarningResponse = z.infer<typeof WarningResponse>;

/** A comment of the review as it went to GitHub. */
export const SentComment = z.object({
  /** "line:<id>" for a comment on lines, "decision:<question id>" for a decision's comment. */
  key: z.string().min(1),
  /** On its lines, on its file, or in the review's own text (GitHub had no place for it in the files). */
  placement: z.enum(["line", "file", "body"]),
  /** The comment and its conversation on GitHub (not for "body"). */
  commentId: z.string().optional(),
  threadId: z.string().optional(),
  url: WebUrl.optional(),
  /** Where in the code it was sent for (path, side, lines): a comment that moves is sent again. */
  place: z.string(),
  /**
   * What the reviewer said when it was sent (the answer and their words, or the comment): when
   * that changes, GitHub's copy is updated.
   */
  sent: z.string(),
  /** Its text on GitHub as last seen: when GitHub's changes, it was edited there. */
  body: z.string(),
  /** Deleted on GitHub: not sent again until it changes here. */
  deleted: z.boolean().optional(),
});
export type SentComment = z.infer<typeof SentComment>;

export const SubmittedReview = z.object({
  url: WebUrl,
  event: z.enum(REVIEW_EVENTS),
  /** The review's own text as submitted. */
  body: z.string(),
  at: z.iso.datetime(),
});
export type SubmittedReview = z.infer<typeof SubmittedReview>;

/** What of the review is on GitHub. */
export const GitHubSync = z.object({
  comments: z.array(SentComment).default([]),
  /** Reviews submitted from here, oldest first. */
  submitted: z.array(SubmittedReview).default([]),
});
export type GitHubSync = z.infer<typeof GitHubSync>;

export const ReviewAnswers = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  pr: PrRef,
  round: z.number().int().positive(),
  /** The bundle's head SHA these answers were given against. */
  headSha: z.string().min(7),
  /**
   * How often the answers were stored. A store that keeps them for several front ends takes a save
   * only on top of the revision it has, so no front end overwrites answers it hasn't seen.
   */
  revision: z.number().int().nonnegative().default(0),
  answers: z.array(Answer).default([]),
  groupVisits: z.array(GroupVisit).default([]),
  stop: ReviewStop.optional(),
  lineComments: z.array(LineComment).default([]),
  warnings: z.array(WarningResponse).default([]),
  /** The reviewer's own words on the PR as a whole, for the review's text. */
  summary: z.string().optional(),
  github: GitHubSync.default({ comments: [], submitted: [] }),
});
export type ReviewAnswers = z.infer<typeof ReviewAnswers>;
