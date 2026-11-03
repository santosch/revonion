import { SCHEMA_VERSION } from "@onion-review/schema";
import type { Answer, LayerId, LineComment, ReviewAnswers, ReviewBundle, Warning } from "@onion-review/schema";
import { LAYERS, type ReviewModel } from "./review-model";

// Pure updates of a ReviewAnswers document. Every function returns a new document.

export function emptyAnswers(bundle: ReviewBundle): ReviewAnswers {
  return {
    schemaVersion: SCHEMA_VERSION,
    pr: { owner: bundle.pr.owner, repo: bundle.pr.repo, number: bundle.pr.number },
    round: bundle.round.number,
    headSha: bundle.pr.headSha,
    answers: [],
    groupVisits: [],
    layers: [],
    lineComments: [],
    warnings: [],
  };
}

/** Answers saved for another PR, round or commit don't apply to this bundle. */
export function answersMatchBundle(answers: ReviewAnswers, bundle: ReviewBundle): boolean {
  return (
    answers.pr.owner === bundle.pr.owner &&
    answers.pr.repo === bundle.pr.repo &&
    answers.pr.number === bundle.pr.number &&
    answers.round === bundle.round.number &&
    answers.headSha === bundle.pr.headSha
  );
}

export function isAnswered(answer: Answer | undefined): boolean {
  return Boolean(answer && (answer.optionId || answer.comment?.trim()));
}

export function findAnswer(answers: ReviewAnswers, questionId: string): Answer | undefined {
  return answers.answers.find((a) => a.questionId === questionId);
}

export function setAnswer(
  answers: ReviewAnswers,
  questionId: string,
  patch: { optionId?: string | undefined; comment?: string | undefined },
  now: Date
): ReviewAnswers {
  const previous = findAnswer(answers, questionId);
  const next: Answer = { ...previous, questionId, ...patch, answeredAt: now.toISOString() };
  // A changed answer is no longer the one that went out.
  delete next.postedUrl;
  if (next.optionId === undefined) delete next.optionId;
  if (!next.comment) delete next.comment;
  const rest = answers.answers.filter((a) => a.questionId !== questionId);
  return { ...answers, answers: isAnswered(next) ? [...rest, next] : rest };
}

export function visitGroup(
  answers: ReviewAnswers,
  groupId: string,
  state: "skimmed" | "reviewed" | null,
  now: Date
): ReviewAnswers {
  const rest = answers.groupVisits.filter((v) => v.groupId !== groupId);
  return {
    ...answers,
    groupVisits: state ? [...rest, { groupId, state, at: now.toISOString() }] : rest,
  };
}

export function groupVisit(answers: ReviewAnswers, groupId: string) {
  return answers.groupVisits.find((v) => v.groupId === groupId)?.state;
}

export function setLayerStatus(
  answers: ReviewAnswers,
  layer: LayerId,
  state: "done" | "stopped" | null,
  now: Date,
  note?: string
): ReviewAnswers {
  const rest = answers.layers.filter((l) => l.layer !== layer);
  if (!state) return { ...answers, layers: rest };
  const entry = { layer, state, at: now.toISOString(), ...(note ? { note } : {}) };
  return { ...answers, layers: [...rest, entry] };
}

export function layerStatus(answers: ReviewAnswers, layer: LayerId) {
  return answers.layers.find((l) => l.layer === layer);
}

/** The layer the review was stopped at, if any. */
export function stoppedAt(answers: ReviewAnswers): LayerId | undefined {
  return LAYERS.find((layer) => layerStatus(answers, layer)?.state === "stopped");
}

export interface Progress {
  questions: { answered: number; total: number };
  groups: { visited: number; total: number };
  layers: Record<LayerId, { answered: number; total: number }>;
}

/** How far the review is; groups count as seen when marked here or viewed on GitHub (`seen`). */
export function progress(model: ReviewModel, answers: ReviewAnswers, seen?: (groupId: string) => boolean): Progress {
  const answered = new Set(answers.answers.filter(isAnswered).map((a) => a.questionId));
  const layers = Object.fromEntries(
    LAYERS.map((layer) => {
      const questions = model.questionsByLayer[layer];
      return [layer, { answered: questions.filter((q) => answered.has(q.id)).length, total: questions.length }];
    })
  ) as Progress["layers"];
  const visited = new Set(answers.groupVisits.map((v) => v.groupId));
  const isSeen = seen ?? ((groupId: string) => visited.has(groupId));
  return {
    questions: {
      answered: model.bundle.questions.filter((q) => answered.has(q.id)).length,
      total: model.bundle.questions.length,
    },
    groups: { visited: model.groups.filter((g) => isSeen(g.id)).length, total: model.groups.length },
    layers,
  };
}

/** Adds a comment on lines of code, or replaces the one with the same id (which then counts as unsent). */
export function putLineComment(answers: ReviewAnswers, comment: LineComment): ReviewAnswers {
  const index = answers.lineComments.findIndex((c) => c.id === comment.id);
  const lineComments = index < 0 ? [...answers.lineComments, comment] : answers.lineComments.with(index, comment);
  return { ...answers, lineComments };
}

export function removeLineComment(answers: ReviewAnswers, id: string): ReviewAnswers {
  return { ...answers, lineComments: answers.lineComments.filter((c) => c.id !== id) };
}

/** Where a warning stands: open, dismissed, or turned into a comment (that still exists). */
export type WarningState = "open" | "dismissed" | "commented";

export function warningState(answers: ReviewAnswers, warning: Warning): WarningState {
  const response = answers.warnings.find((r) => r.warningId === warning.id);
  if (!response) return "open";
  if (response.state === "dismissed") return "dismissed";
  // A comment deleted again leaves the warning open.
  return answers.lineComments.some((c) => c.id === response.lineCommentId) ? "commented" : "open";
}

/** Records what the reviewer did with a warning; null opens it again. */
export function respondToWarning(
  answers: ReviewAnswers,
  warningId: string,
  response: { state: "dismissed" } | { state: "commented"; lineCommentId: string } | null,
  now: Date
): ReviewAnswers {
  const others = answers.warnings.filter((r) => r.warningId !== warningId);
  return {
    ...answers,
    warnings: response ? [...others, { warningId, ...response, at: now.toISOString() }] : others,
  };
}
