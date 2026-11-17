import { SCHEMA_VERSION } from "@revonion/schema";
import type { Answer, LayerId, LineComment, ReviewAnswers, ReviewBundle, Warning } from "@revonion/schema";
import { LAYERS, type ReviewModel } from "./review-model";

// Pure updates of a ReviewAnswers document. Every function returns a new document.

export function emptyAnswers(bundle: ReviewBundle): ReviewAnswers {
  return {
    schemaVersion: SCHEMA_VERSION,
    pr: { owner: bundle.pr.owner, repo: bundle.pr.repo, number: bundle.pr.number },
    round: bundle.round.number,
    headSha: bundle.pr.headSha,
    revision: 0,
    answers: [],
    groupVisits: [],
    lineComments: [],
    warnings: [],
    github: { comments: [], submitted: [] },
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

/** Stops the review where the reviewer is, with what has to change first; null resumes it. */
export function setStop(
  answers: ReviewAnswers,
  stop: { where: string; note?: string } | null,
  now: Date
): ReviewAnswers {
  const next: ReviewAnswers = { ...answers };
  if (!stop) delete next.stop;
  else next.stop = { where: stop.where, at: now.toISOString(), ...(stop.note ? { note: stop.note } : {}) };
  return next;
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

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Three-way merge of a keyed list: what only one side changed (added, edited or removed) since
 * `base` wins; what both changed keeps `mine`.
 */
function mergeBy<T>(base: readonly T[], mine: readonly T[], theirs: readonly T[], key: (item: T) => string): T[] {
  const b = new Map(base.map((x) => [key(x), x]));
  const m = new Map(mine.map((x) => [key(x), x]));
  const t = new Map(theirs.map((x) => [key(x), x]));
  const merged: T[] = [];
  for (const k of new Set([...m.keys(), ...t.keys()])) {
    const [before, ours, others] = [b.get(k), m.get(k), t.get(k)];
    if (ours && others) merged.push(same(ours, before) ? others : ours);
    // Removed on the other side, and not changed here: it stays removed.
    else if (ours) {
      if (!(before && same(ours, before))) merged.push(ours);
    } else if (others && !(before && same(others, before))) merged.push(others);
  }
  return merged;
}

const merge3 = <T>(base: T, mine: T, theirs: T): T => (same(mine, base) ? theirs : mine);

/**
 * Answers changed here (`mine`) and stored meanwhile by another front end (`theirs`), both since
 * `base` (the answers as last stored that this front end knew; null when it knew none): one
 * document with both sides' changes, at the stored revision. Decisions merge by question, visits by
 * group, comments by id, warnings by warning, GitHub records by key and submitted reviews by time.
 */
export function mergeAnswers(base: ReviewAnswers | null, mine: ReviewAnswers, theirs: ReviewAnswers): ReviewAnswers {
  // Knowing no stored answers, everything on either side is new.
  const { schemaVersion, pr, round, headSha } = mine;
  const was: ReviewAnswers = base ?? {
    schemaVersion,
    pr,
    round,
    headSha,
    revision: 0,
    answers: [],
    groupVisits: [],
    lineComments: [],
    warnings: [],
    github: { comments: [], submitted: [] },
  };
  const merged: ReviewAnswers = {
    ...mine,
    revision: theirs.revision,
    answers: mergeBy(was.answers, mine.answers, theirs.answers, (a) => a.questionId),
    groupVisits: mergeBy(was.groupVisits, mine.groupVisits, theirs.groupVisits, (v) => v.groupId),
    lineComments: mergeBy(was.lineComments, mine.lineComments, theirs.lineComments, (c) => c.id),
    warnings: mergeBy(was.warnings, mine.warnings, theirs.warnings, (w) => w.warningId),
    github: {
      comments: mergeBy(was.github.comments, mine.github.comments, theirs.github.comments, (c) => c.key),
      submitted: mergeBy(was.github.submitted, mine.github.submitted, theirs.github.submitted, (s) => s.at).toSorted(
        (a, b) => a.at.localeCompare(b.at)
      ),
    },
  };
  const summary = merge3(was.summary, mine.summary, theirs.summary);
  const stop = merge3(was.stop, mine.stop, theirs.stop);
  delete merged.summary;
  delete merged.stop;
  return { ...merged, ...(summary !== undefined ? { summary } : {}), ...(stop ? { stop } : {}) };
}

/** Whether two answer documents say the same, whatever their revisions. */
export const sameAnswers = (a: ReviewAnswers, b: ReviewAnswers) => same({ ...a, revision: 0 }, { ...b, revision: 0 });
