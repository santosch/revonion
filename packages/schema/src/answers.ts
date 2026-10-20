import { z } from "zod";
import { Id, LayerId, PrRef, SCHEMA_VERSION, WebUrl } from "./common.js";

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

export const ReviewAnswers = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  pr: PrRef,
  round: z.number().int().positive(),
  /** The bundle's head SHA these answers were given against. */
  headSha: z.string().min(7),
  answers: z.array(Answer).default([]),
  groupVisits: z.array(GroupVisit).default([]),
  layers: z.array(LayerStatus).default([]),
});
export type ReviewAnswers = z.infer<typeof ReviewAnswers>;
