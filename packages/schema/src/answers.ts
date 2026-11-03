import { z } from "zod";
import { Id, LayerId, PrRef, SCHEMA_VERSION, WebUrl } from "./common.ts";

/** A human's answer to one question. Kept separate from the read-only bundle. */
export const Answer = z.object({
  questionId: Id,
  optionId: Id.optional(),
  comment: z.string().optional(),
  answeredAt: z.iso.datetime(),
  /** Set once the answer went out as a GitHub review comment. */
  postedUrl: WebUrl.optional(),
});
export type Answer = z.infer<typeof Answer>;

export const GroupVisit = z.object({
  groupId: Id,
  state: z.enum(["skimmed", "reviewed"]),
  at: z.iso.datetime(),
});
export type GroupVisit = z.infer<typeof GroupVisit>;

export const LayerStatus = z.object({
  layer: LayerId,
  state: z.enum(["done", "stopped"]),
  note: z.string().optional(),
  at: z.iso.datetime(),
});
export type LayerStatus = z.infer<typeof LayerStatus>;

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
    /** Set once the comment went out to GitHub. */
    postedUrl: WebUrl.optional(),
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

export const ReviewAnswers = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  pr: PrRef,
  round: z.number().int().positive(),
  /** The bundle's head SHA these answers were given against. */
  headSha: z.string().min(7),
  answers: z.array(Answer).default([]),
  groupVisits: z.array(GroupVisit).default([]),
  layers: z.array(LayerStatus).default([]),
  lineComments: z.array(LineComment).default([]),
  warnings: z.array(WarningResponse).default([]),
});
export type ReviewAnswers = z.infer<typeof ReviewAnswers>;
