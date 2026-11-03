import type { Anchor, Answer, Question, QuestionOption, ReviewAnswers } from "@revonion/schema";
import { findAnswer, isAnswered, layerStatus, stoppedAt } from "./answers";
import { linesInRange, parsePatch, snippetLines } from "./diff";
import { languageFor } from "./language";
import { inDiff, rangeText, type LineRange } from "./line-comments";
import { LAYER_INFO, type ReviewModel } from "./review-model";

// What a review sends back to the author. Answers that say "fine" produce nothing: only requests
// for change and the reviewer's own words become comments, each pinned to the code it is about.
// Comments on lines of code go along as they are.

export interface CodeQuote {
  path: string;
  side: "old" | "new";
  startLine: number;
  endLine: number;
  code: string;
  language: string | null;
  /** The lines on GitHub, at the reviewed commit. */
  url: string;
  /** Within one hunk of the diff, so GitHub takes an inline comment there. */
  inDiff: boolean;
}

export interface ReviewComment {
  id: string;
  /** Set for comments that answer a question. */
  questionId?: string;
  title?: string;
  body: string;
  /** Where the comment belongs; absent for comments about the PR as a whole. */
  quote?: CodeQuote;
}

export interface ReviewDraft {
  /** Set when the reviewer stopped the review at a layer, with what has to change first. */
  stopped?: { layer: string; note?: string };
  comments: ReviewComment[];
  /** Answers that needed no comment, counted for the summary. */
  fineCount: number;
}

/** Whether an answer has something to say: a change request, or a comment of the reviewer's own. */
export function needsComment(question: Question, answer: Answer | undefined): boolean {
  if (!isAnswered(answer)) return false;
  const option = question.options.find((o) => o.id === answer?.optionId);
  return Boolean(answer?.comment?.trim()) || option?.outcome === "change";
}

/** Rendered files (Markdown) only take line anchors in their source view. */
const RENDERED = /\.(md|mdx|markdown)$/i;

function codeQuote(model: ReviewModel, range: LineRange, code: string, language: string | null): CodeQuote {
  const { owner, repo, baseSha, mergeBaseSha, headSha } = model.bundle.pr;
  // Old line numbers come from the diff, which starts at the merge base.
  const sha = range.side === "old" ? (mergeBaseSha ?? baseSha) : headSha;
  // The old side of a moved file lives at its old path.
  const file = model.bundle.files.find((f) => f.path === range.path);
  const path = range.side === "old" ? (file?.previousPath ?? range.path) : range.path;
  const lines = range.startLine === range.endLine ? `L${range.startLine}` : `L${range.startLine}-L${range.endLine}`;
  const plain = RENDERED.test(path) ? "?plain=1" : "";
  return {
    path: range.path,
    side: range.side,
    startLine: range.startLine,
    endLine: range.endLine,
    code,
    language,
    url: `https://github.com/${owner}/${repo}/blob/${sha}/${path.split("/").map(encodeURIComponent).join("/")}${plain}#${lines}`,
    inDiff: inDiff(model, range),
  };
}

function anchorQuote(model: ReviewModel, anchor: Anchor): CodeQuote | undefined {
  const ref = anchor.hunkId ? model.hunkById.get(anchor.hunkId) : undefined;
  if (ref) {
    const code = linesInRange(parsePatch(ref.hunk), anchor)
      .map((l) => l.text)
      .join("\n");
    return codeQuote(model, anchor, code, languageFor(ref.file.path, ref.file.language));
  }
  if (anchor.snippet) {
    const code = linesInRange(snippetLines(anchor.snippet), { ...anchor, side: "new" })
      .map((l) => l.text)
      .join("\n");
    // A snippet's lines are numbered in the version it comes from.
    const side = anchor.snippet.ref === "base" ? "old" : "new";
    const language = languageFor(anchor.snippet.path, anchor.snippet.language);
    return { ...codeQuote(model, { ...anchor, side }, code, language), inDiff: false };
  }
  // An anchor with only a path and lines: its code from wherever the review has it.
  const file = model.bundle.files.find((f) => f.path === anchor.path);
  return codeQuote(model, anchor, rangeText(model, anchor) ?? "", languageFor(anchor.path, file?.language));
}

/** A label that says nothing but "both" or "all of them" ("Do both changes", "All of the above"). */
const ONLY_COMBINES =
  /^(?:(?:do|make|apply|take|choose)\s+)?(?:both|all)(?:\s+(?:of\s+)?(?:them|these|three|the\s+above|changes?|options?))*\s*\.?$/i;

/**
 * The options a chosen one stands for together: those it names, or, for a label that says only
 * "both" or "all of them", the other options that ask for a change.
 */
export function combinedOptions(question: Question, option: QuestionOption): QuestionOption[] {
  if (option.combines.length > 0) return question.options.filter((o) => option.combines.includes(o.id));
  if (!ONLY_COMBINES.test(option.label.trim())) return [];
  return question.options.filter((o) => o.id !== option.id && o.outcome === "change");
}

const blockquote = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n");

/** An option as a line of the comment: its label (in bold, for the chosen one) and what it means. */
const described = (option: QuestionOption, bold = false) => {
  const label = bold ? `**${option.label}**` : option.label;
  return option.description?.trim() ? `${label}: ${option.description.trim()}` : label;
};

/**
 * A decision's comment, readable without the review: the question, the chosen answer (with the
 * options it combines), the facts it was decided on (folded away), and the reviewer's own words.
 */
function bodyFor(question: Question, answer: Answer): string {
  const option = question.options.find((o) => o.id === answer.optionId);
  const parts = [blockquote(question.question)];
  if (option) {
    const combined = combinedOptions(question, option).map((o) => `- ${described(o)}`);
    parts.push([described(option, true), ...combined].join("\n"));
  }
  if (question.context.trim()) {
    parts.push(`<details><summary>What this was decided on</summary>\n\n${question.context.trim()}\n\n</details>`);
  }
  if (answer.comment?.trim()) parts.push(answer.comment.trim());
  return parts.join("\n\n");
}

export function buildReviewDraft(model: ReviewModel, answers: ReviewAnswers): ReviewDraft {
  const comments: ReviewComment[] = [];
  let fineCount = 0;
  for (const question of model.bundle.questions) {
    const answer = findAnswer(answers, question.id);
    if (!answer || !isAnswered(answer)) continue;
    if (!needsComment(question, answer)) {
      fineCount++;
      continue;
    }
    const anchor = question.anchors[0];
    const anchored = anchor ? anchorQuote(model, anchor) : undefined;
    comments.push({
      id: question.id,
      questionId: question.id,
      title: question.title,
      body: bodyFor(question, answer),
      ...(anchored ? { quote: anchored } : {}),
    });
  }
  const byPlace = (a: LineRange, b: LineRange) =>
    a.path.localeCompare(b.path) || a.startLine - b.startLine || a.side.localeCompare(b.side);
  for (const comment of answers.lineComments.toSorted(byPlace)) {
    if (!comment.body.trim()) continue;
    const file = model.bundle.files.find((f) => f.path === comment.path);
    const language = languageFor(comment.path, file?.language);
    comments.push({
      id: comment.id,
      body: comment.body.trim(),
      quote: codeQuote(model, comment, rangeText(model, comment) ?? "", language),
    });
  }
  const stopLayer = stoppedAt(answers);
  const note = stopLayer ? layerStatus(answers, stopLayer)?.note : undefined;
  return {
    ...(stopLayer ? { stopped: { layer: LAYER_INFO[stopLayer].title, ...(note ? { note } : {}) } } : {}),
    comments,
    fineCount,
  };
}

/** A fence that the quoted code can't close: one backtick more than the longest run inside. */
function fence(code: string): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  return "`".repeat(longest + 1);
}

/** A comment's title and the code it is about, with a link to the lines. */
function commentHead(comment: ReviewComment): string[] {
  const { quote, title } = comment;
  const heading = title ? `**${title}**` : "";
  if (!quote) return heading ? [heading, ""] : [];
  const lines = quote.startLine === quote.endLine ? `${quote.startLine}` : `${quote.startLine}-${quote.endLine}`;
  const link = `[\`${quote.path}:${lines}\`](${quote.url})`;
  const out = [[heading, link].filter(Boolean).join(" · "), ""];
  if (quote.code) {
    const f = fence(quote.code);
    out.push(`${f}${quote.language ?? ""}`, quote.code, f, "");
  }
  return out;
}

/** The review as Markdown for a single GitHub comment: each point with its code and a link to it. */
export function draftToMarkdown(model: ReviewModel, draft: ReviewDraft): string {
  const { pr, round } = model.bundle;
  const out = [`## Review of #${pr.number} ${pr.title} (round ${round.number})`, ""];
  if (draft.stopped) {
    out.push(
      `**Stopped at ${draft.stopped.layer}.** ${draft.stopped.note ?? "The approach needs another look before the details."}`,
      ""
    );
  }
  if (draft.comments.length === 0) {
    out.push(draft.stopped ? "" : "Looks good to me: nothing to change.");
    return out.join("\n").trimEnd() + "\n";
  }
  draft.comments.forEach((comment, i) => {
    if (i > 0) out.push("---", "");
    out.push(...commentHead(comment), comment.body, "");
  });
  return out.join("\n").trimEnd() + "\n";
}

/**
 * The draft in the shape of GitHub's "create a review" API: comments on lines of the diff go
 * inline on their lines, the rest (with their code quoted) into the review body.
 */
export function draftToGitHubReview(model: ReviewModel, draft: ReviewDraft) {
  const inline = draft.comments.filter((c) => c.quote?.inDiff);
  const general = draft.comments.filter((c) => !c.quote?.inDiff);
  const body = [
    draft.stopped ? `**Stopped at ${draft.stopped.layer}.** ${draft.stopped.note ?? ""}`.trim() : "",
    ...general.map((c) => [...commentHead(c), c.body].join("\n")),
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");
  // GitHub needs a body for a review that comments.
  const fallback =
    inline.length > 0
      ? `${inline.length} comment${inline.length === 1 ? "" : "s"} on the code.`
      : "Looks good to me: nothing to change.";
  return {
    commit_id: model.bundle.pr.headSha,
    event: "COMMENT" as const,
    body: body || fallback,
    comments: inline.map((c) => {
      const quote = c.quote!;
      const side = quote.side === "old" ? ("LEFT" as const) : ("RIGHT" as const);
      return {
        path: quote.path,
        line: quote.endLine,
        side,
        ...(quote.startLine !== quote.endLine ? { start_line: quote.startLine, start_side: side } : {}),
        body: c.title ? `**${c.title}**\n\n${c.body}` : c.body,
      };
    }),
  };
}
