import type { Anchor, Answer, Question, ReviewAnswers } from "@onion-review/schema";
import { findAnswer, isAnswered, layerStatus, stoppedAt } from "./answers";
import { linesInRange, parsePatch, snippetLines } from "./diff";
import { languageFor } from "./language";
import { LAYER_INFO, type ReviewModel } from "./review-model";

// What a review sends back to the author. Answers that say "fine" produce nothing: only requests
// for change and the reviewer's own words become comments, each pinned to the code it is about.

export interface CodeQuote {
  path: string;
  side: "old" | "new";
  startLine: number;
  endLine: number;
  code: string;
  language: string | null;
  /** The lines on GitHub, at the reviewed commit. */
  url: string;
}

export interface ReviewComment {
  questionId: string;
  title: string;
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

function quoteFor(model: ReviewModel, anchor: Anchor): CodeQuote | undefined {
  const { owner, repo, baseSha, headSha } = model.bundle.pr;
  let code: string | undefined;
  let language: string | null = null;
  const ref = anchor.hunkId ? model.hunkById.get(anchor.hunkId) : undefined;
  if (ref) {
    code = linesInRange(parsePatch(ref.hunk), anchor)
      .map((l) => l.text)
      .join("\n");
    language = languageFor(ref.file.path, ref.file.language);
  } else if (anchor.snippet) {
    code = linesInRange(snippetLines(anchor.snippet), { ...anchor, side: "new" })
      .map((l) => l.text)
      .join("\n");
    language = languageFor(anchor.snippet.path, anchor.snippet.language);
  }
  if (code === undefined) return undefined;
  const sha = anchor.side === "old" ? baseSha : headSha;
  const lines =
    anchor.startLine === anchor.endLine ? `L${anchor.startLine}` : `L${anchor.startLine}-L${anchor.endLine}`;
  return {
    path: anchor.path,
    side: anchor.side,
    startLine: anchor.startLine,
    endLine: anchor.endLine,
    code,
    language,
    url: `https://github.com/${owner}/${repo}/blob/${sha}/${anchor.path.split("/").map(encodeURIComponent).join("/")}#${lines}`,
  };
}

function bodyFor(question: Question, answer: Answer): string {
  const option = question.options.find((o) => o.id === answer.optionId);
  const parts: string[] = [];
  if (option?.outcome === "change") parts.push(option.label);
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
    const quote = anchor ? quoteFor(model, anchor) : undefined;
    comments.push({
      questionId: question.id,
      title: question.title,
      body: bodyFor(question, answer),
      ...(quote ? { quote } : {}),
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
    const { quote } = comment;
    if (quote) {
      const lines = quote.startLine === quote.endLine ? `${quote.startLine}` : `${quote.startLine}-${quote.endLine}`;
      const f = fence(quote.code);
      out.push(
        `**${comment.title}** · [\`${quote.path}:${lines}\`](${quote.url})`,
        "",
        `${f}${quote.language ?? ""}`,
        quote.code,
        f,
        ""
      );
    } else {
      out.push(`**${comment.title}**`, "");
    }
    out.push(comment.body, "");
  });
  return out.join("\n").trimEnd() + "\n";
}

/**
 * The draft in the shape of GitHub's "create a review" API: comments with a code quote go inline
 * on their lines, the rest into the review body.
 */
export function draftToGitHubReview(model: ReviewModel, draft: ReviewDraft) {
  const inline = draft.comments.filter((c) => c.quote);
  const general = draft.comments.filter((c) => !c.quote);
  const body = [
    draft.stopped ? `**Stopped at ${draft.stopped.layer}.** ${draft.stopped.note ?? ""}`.trim() : "",
    ...general.map((c) => `**${c.title}**\n\n${c.body}`),
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");
  return {
    commit_id: model.bundle.pr.headSha,
    event: "COMMENT" as const,
    body,
    comments: inline.map((c) => {
      const quote = c.quote!;
      const side = quote.side === "old" ? ("LEFT" as const) : ("RIGHT" as const);
      return {
        path: quote.path,
        line: quote.endLine,
        side,
        ...(quote.startLine !== quote.endLine ? { start_line: quote.startLine, start_side: side } : {}),
        body: `**${c.title}**\n\n${c.body}`,
      };
    }),
  };
}
