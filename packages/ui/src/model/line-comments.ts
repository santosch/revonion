import type { CodeSnippet, LineComment } from "@onion-review/schema";
import { parsePatch, snippetLines } from "./diff";
import type { ReviewModel } from "./review-model";

// Comments on lines of code, as on GitHub: on one side of a file (the old or the new code), on one
// line or a range. A comment can carry a suggestion, a ```suggestion block with replacement lines.

export type Side = LineComment["side"];

export interface LineRange {
  path: string;
  side: Side;
  startLine: number;
  endLine: number;
}

const covers = (range: LineRange, no: number | undefined) =>
  no !== undefined && no >= range.startLine && no <= range.endLine;

/** Every snippet of code in the bundle that isn't part of the diff. */
function snippets(model: ReviewModel): CodeSnippet[] {
  return model.bundle.questions.flatMap((q) => [
    ...(q.kind === "pattern" ? q.existing : q.kind === "atypical" ? q.typical : []),
    ...q.anchors.flatMap((a) => (a.snippet ? [a.snippet] : [])),
  ]);
}

/** The code of a range of lines, if the review has it: from the file, its hunks, or a snippet. */
export function rangeText(model: ReviewModel, range: LineRange): string | undefined {
  const count = range.endLine - range.startLine + 1;
  const file = model.bundle.files.find((f) => f.path === range.path);
  if (file) {
    const content = range.side === "new" ? file.headContent : file.baseContent;
    if (content !== undefined)
      return content
        .split("\n")
        .slice(range.startLine - 1, range.endLine)
        .join("\n");
    const lines = file.hunks
      .flatMap((h) => parsePatch(h))
      .filter((l) => covers(range, range.side === "new" ? l.newNo : l.oldNo));
    if (lines.length === count) return lines.map((l) => l.text).join("\n");
  }
  for (const snippet of snippets(model)) {
    if (snippet.path !== range.path || (snippet.ref === "base") !== (range.side === "old")) continue;
    const lines = snippetLines(snippet).filter((l) => covers(range, l.newNo));
    if (lines.length === count) return lines.map((l) => l.text).join("\n");
  }
  return undefined;
}

/**
 * Whether a range lies within one hunk of the PR's diff. Only those lines can carry an inline
 * comment on GitHub; comments on other lines go into the review's body.
 */
export function inDiff(model: ReviewModel, range: LineRange): boolean {
  const file = model.bundle.files.find((f) => f.path === range.path);
  return Boolean(
    file?.hunks.some((h) => {
      const [start, count] = range.side === "new" ? [h.newStart, h.newLines] : [h.oldStart, h.oldLines];
      return range.startLine >= start && range.endLine <= start + count - 1;
    })
  );
}

/** A part of a comment's body; `at` is where it starts in the body. */
export type BodyPart = { kind: "text"; at: number; text: string } | { kind: "suggestion"; at: number; code: string };

const SUGGESTION = /^(`{3,})suggestion[ \t]*\n([\s\S]*?)\n?^\1[ \t]*$/gm;

/** A comment's body as text and suggestions, in order. */
export function bodyParts(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  let last = 0;
  for (const match of body.matchAll(SUGGESTION)) {
    const text = body.slice(last, match.index).trim();
    if (text) parts.push({ kind: "text", at: last, text });
    parts.push({ kind: "suggestion", at: match.index, code: match[2] ?? "" });
    last = match.index + match[0].length;
  }
  const rest = body.slice(last).trim();
  if (rest) parts.push({ kind: "text", at: last, text: rest });
  return parts;
}

/** A suggestion block that starts out as the lines it would replace, as GitHub's "Suggest" does. */
export function suggestionBlock(code: string): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}suggestion\n${code}\n${fence}`;
}

export function newCommentId(): string {
  return `lc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
