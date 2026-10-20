import type { Anchor, CodeSnippet, Hunk } from "@onion-review/schema";

export interface CodeLine {
  kind: "add" | "del" | "ctx";
  oldNo?: number;
  newNo?: number;
  text: string;
  /** Highlighted because an anchor points here. */
  marked?: boolean;
}

/** Turns a hunk's unified-diff body into numbered lines. */
export function parsePatch(hunk: Hunk): CodeLine[] {
  const lines: CodeLine[] = [];
  let oldNo = hunk.oldStart;
  let newNo = hunk.newStart;
  for (const raw of hunk.patch.split("\n")) {
    if (raw.startsWith("\\")) continue; // "\ No newline at end of file"
    const sign = raw[0];
    const text = raw.slice(1);
    if (sign === "+") lines.push({ kind: "add", newNo: newNo++, text });
    else if (sign === "-") lines.push({ kind: "del", oldNo: oldNo++, text });
    else lines.push({ kind: "ctx", oldNo: oldNo++, newNo: newNo++, text: sign === " " ? text : raw });
  }
  return lines;
}

export function snippetLines(snippet: CodeSnippet): CodeLine[] {
  return snippet.code.split("\n").map((text, i) => ({ kind: "ctx", newNo: snippet.startLine + i, text }));
}

const lineNo = (line: CodeLine, side: "old" | "new") => (side === "new" ? line.newNo : line.oldNo);

/**
 * The lines an anchor points at, with some context around them. Lines inside the anchored range
 * are marked.
 */
export function anchorExcerpt(lines: CodeLine[], anchor: Anchor, context = 2): CodeLine[] {
  const inRange = (line: CodeLine) => {
    const no = lineNo(line, anchor.side);
    return no !== undefined && no >= anchor.startLine && no <= anchor.endLine;
  };
  const first = lines.findIndex(inRange);
  if (first === -1) return lines;
  let last = first;
  lines.forEach((line, i) => {
    if (inRange(line)) last = i;
  });
  return lines
    .slice(Math.max(0, first - context), last + context + 1)
    .map((line) => ({ ...line, marked: inRange(line) }));
}

/** A stable React key for a line within one hunk or snippet. */
export function lineKey(line: CodeLine): string {
  return `${line.kind}:${line.oldNo ?? ""}:${line.newNo ?? ""}`;
}
