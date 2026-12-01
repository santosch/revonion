import type { Anchor, CodeSnippet, Hunk } from "@revonion/schema";

export interface CodeLine {
  kind: "add" | "del" | "ctx";
  oldNo?: number;
  newNo?: number;
  text: string;
  /** Tells the line apart where its numbers don't (a removed line of code that moved here). */
  key?: string;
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

/**
 * A snippet of a file of the PR with the PR's changes in it: where a change covers the snippet's
 * lines, its added and removed lines take their place; the rest stays context, numbered on both
 * sides. Null when no change touches the snippet's lines.
 */
export function snippetWithChanges(snippet: CodeSnippet, hunks: Hunk[]): CodeLine[] | null {
  const side = snippet.ref === "base" ? "old" : "new";
  // Where a change's lines start and how many there are on one side. A side without lines names
  // the line before them as its start.
  const span = (start: number, count: number) => ({ start: count === 0 ? start + 1 : start, count });
  const here = (h: Hunk) => (side === "new" ? span(h.newStart, h.newLines) : span(h.oldStart, h.oldLines));
  const there = (h: Hunk) => (side === "new" ? span(h.oldStart, h.oldLines) : span(h.newStart, h.newLines));
  const texts = snippet.code.split("\n");
  const first = snippet.startLine;
  const last = first + texts.length - 1;
  const touching = hunks
    .filter((h) => here(h).start <= last && here(h).start + Math.max(here(h).count, 1) - 1 >= first)
    .toSorted((a, b) => here(a).start - here(b).start);
  if (touching.length === 0) return null;

  const lines: CodeLine[] = [];
  let i = 0;
  // Context lines, numbered on the other side too: shifted by the changes before them.
  const context = (shift: number, until: number) => {
    for (; i < texts.length && first + i < until; i++) {
      const no = first + i;
      const text = texts[i] ?? "";
      lines.push(
        side === "new"
          ? { kind: "ctx", newNo: no, oldNo: no + shift, text }
          : { kind: "ctx", oldNo: no, newNo: no + shift, text }
      );
    }
  };
  let shift = there(touching[0]!).start - here(touching[0]!).start;
  for (const hunk of touching) {
    context(shift, here(hunk).start);
    lines.push(...parsePatch(hunk));
    // The snippet's own copy of the lines the change covers is left out.
    const end = here(hunk).start + here(hunk).count;
    for (; i < texts.length && first + i < end; i++);
    shift = there(hunk).start + there(hunk).count - end;
  }
  context(shift, Infinity);
  return lines;
}

const lineNo = (line: CodeLine, side: "old" | "new") => (side === "new" ? line.newNo : line.oldNo);

/**
 * The lines an anchor points at, with some context around them. Lines inside the anchored range
 * are marked, and so are lines of the other side between them (removed lines in the middle).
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
  const start = Math.max(0, first - context);
  return lines
    .slice(start, last + context + 1)
    .map((line, i) => ({ ...line, marked: start + i >= first && start + i <= last }));
}

/** A stable React key for a line within one hunk or snippet. */
export function lineKey(line: CodeLine): string {
  return line.key ?? `${line.kind}:${line.oldNo ?? ""}:${line.newNo ?? ""}`;
}

/** One row of a side-by-side diff: indexes into the unified lines, either side may be empty. */
export interface SplitRow {
  left?: number;
  right?: number;
}

/**
 * Pairs unified diff lines into side-by-side rows: context on both sides, each run of removed
 * lines next to the added lines that follow it, leftovers alone on their side.
 */
export function toSplitRows(lines: CodeLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i]!.kind === "ctx") {
      rows.push({ left: i, right: i });
      i++;
      continue;
    }
    const removed: number[] = [];
    const added: number[] = [];
    while (i < lines.length && lines[i]!.kind === "del") removed.push(i++);
    while (i < lines.length && lines[i]!.kind === "add") added.push(i++);
    for (let k = 0; k < Math.max(removed.length, added.length); k++) {
      rows.push({
        ...(removed[k] !== undefined ? { left: removed[k] } : {}),
        ...(added[k] !== undefined ? { right: added[k] } : {}),
      });
    }
  }
  return rows;
}

/** The lines inside an anchor's range, on the anchor's side of the diff. */
export function linesInRange(lines: CodeLine[], anchor: Anchor): CodeLine[] {
  return lines.filter((line) => {
    if (anchor.side === "new" ? line.kind === "del" : line.kind === "add") return false;
    const no = lineNo(line, anchor.side);
    return no !== undefined && no >= anchor.startLine && no <= anchor.endLine;
  });
}

/** Tabs in code are shown four columns wide. */
export const TAB_WIDTH = 4;

/**
 * How many monospace columns the longest line needs, tabs expanded. Code columns are at least this
 * wide, so lines never wrap; the code block scrolls sideways instead when the screen is narrower.
 */
export function codeWidth(lines: CodeLine[]): number {
  let widest = 0;
  for (const line of lines) {
    let width = 0;
    for (const char of line.text) width += char === "\t" ? TAB_WIDTH - (width % TAB_WIDTH) : 1;
    widest = Math.max(widest, width);
  }
  return widest;
}
