import type { FileChange, Hunk } from "@revonion/schema";
import { parsePatch, type CodeLine } from "./diff";

// A changed file as the reviewer sees it: its hunks, and the unchanged stretches between them
// ("gaps"), which can be revealed line by line when the bundle has the file's content.

/** Unchanged lines before, between or after hunks, by their new line numbers (inclusive). */
export interface Gap {
  id: string;
  from: number;
  /** The last line; null when it isn't known (the end of a file whose content isn't in the bundle). */
  to: number | null;
  /** Old line number = new line number + offset, for every line in the gap. */
  oldOffset: number;
  /** Where the gap is: it can only grow away from the hunks next to it. */
  position: "start" | "between" | "end";
}

export type FileSegment = { kind: "hunk"; hunk: Hunk; shown: boolean } | { kind: "gap"; gap: Gap };

/** How many lines a file's content has (a final newline doesn't start another line). */
export function lineCount(content: string): number {
  if (content === "") return 0;
  const lines = content.split("\n").length;
  return content.endsWith("\n") ? lines - 1 : lines;
}

/** The first new and old line a hunk covers (a hunk that adds or removes nothing "starts" after its line). */
const firstNew = (h: Hunk) => (h.newLines === 0 ? h.newStart + 1 : h.newStart);
const firstOld = (h: Hunk) => (h.oldLines === 0 ? h.oldStart + 1 : h.oldStart);

/**
 * The file as segments: every hunk of the file (marked `shown` when it belongs to what's being
 * viewed) and the gaps around them. Hunks of other groups stay in place, so revealing a gap never
 * shows changed lines as if they were unchanged.
 */
export function fileSegments(file: FileChange, shownHunkIds?: ReadonlySet<string>): FileSegment[] {
  const hunks = file.hunks.toSorted((a, b) => a.newStart - b.newStart);
  const total = file.headContent === undefined ? null : lineCount(file.headContent);
  const segments: FileSegment[] = [];
  let nextNew = 1; // the first new line not covered yet
  let previous: Hunk | undefined;
  for (const hunk of hunks) {
    const start = firstNew(hunk);
    if (start > nextNew) {
      segments.push({
        kind: "gap",
        gap: {
          id: `${previous?.id ?? "start"}~${hunk.id}`,
          from: nextNew,
          to: start - 1,
          oldOffset: firstOld(hunk) - start,
          position: previous ? "between" : "start",
        },
      });
    }
    segments.push({ kind: "hunk", hunk, shown: !shownHunkIds || shownHunkIds.has(hunk.id) });
    nextNew = start + hunk.newLines;
    previous = hunk;
  }
  // A new or deleted file is all hunk: nothing follows it.
  if (previous && file.status !== "deleted" && file.status !== "added" && (total === null || total >= nextNew)) {
    const nextOld = firstOld(previous) + previous.oldLines;
    segments.push({
      kind: "gap",
      gap: { id: `${previous.id}~end`, from: nextNew, to: total, oldOffset: nextOld - nextNew, position: "end" },
    });
  }
  return segments;
}

/**
 * A stretch of a file between the changes shown that holds changes of other groups: those
 * changes and the unchanged lines around them, as one.
 */
export interface Elsewhere {
  id: string;
  segments: FileSegment[];
  /** The other groups' changes in it. */
  hunks: Hunk[];
  /** How many lines of the new file it spans; null when that isn't known (to the end of a file without its content). */
  lines: number | null;
}

/**
 * The segments with each stretch between the changes shown that holds other groups' changes
 * folded into one: a file opened for one group's change starts at that change, not under rows of
 * what belongs elsewhere. Stretches of unchanged lines alone stay as they are.
 */
export function foldElsewhere(segments: FileSegment[]): (FileSegment | { kind: "elsewhere"; elsewhere: Elsewhere })[] {
  const out: (FileSegment | { kind: "elsewhere"; elsewhere: Elsewhere })[] = [];
  let run: FileSegment[] = [];
  const flush = () => {
    const hunks = run.flatMap((s) => (s.kind === "hunk" ? [s.hunk] : []));
    if (hunks.length === 0) out.push(...run);
    else {
      let lines: number | null = 0;
      for (const s of run) {
        const size = s.kind === "gap" ? gapSize(s.gap) : s.hunk.newLines;
        lines = lines === null || size === null ? null : lines + size;
      }
      const id = `elsewhere:${run.map((s) => (s.kind === "gap" ? s.gap.id : s.hunk.id)).join("+")}`;
      out.push({ kind: "elsewhere", elsewhere: { id, segments: run, hunks, lines } });
    }
    run = [];
  };
  for (const segment of segments) {
    if (segment.kind === "hunk" && segment.shown) {
      flush();
      out.push(segment);
    } else run.push(segment);
  }
  flush();
  return out;
}

/** How many lines a gap hides, if known. */
export function gapSize(gap: Gap): number | null {
  return gap.to === null ? null : gap.to - gap.from + 1;
}

/** Whether a gap's lines can be revealed: the file's content is in the bundle. */
export function canReveal(file: FileChange): boolean {
  return file.headContent !== undefined;
}

const headLines = new WeakMap<FileChange, string[]>();

/** The new file's lines, split once per file. */
function linesOf(file: FileChange & { headContent: string }): string[] {
  let lines = headLines.get(file);
  if (!lines) {
    lines = file.headContent.split("\n");
    headLines.set(file, lines);
  }
  return lines;
}

/** The unchanged lines `from`..`to` of a gap, numbered on both sides. */
export function gapLines(file: FileChange, gap: Gap, from: number, to: number): CodeLine[] {
  if (file.headContent === undefined) return [];
  const text = linesOf({ ...file, headContent: file.headContent });
  const lines: CodeLine[] = [];
  for (let no = Math.max(from, gap.from); no <= Math.min(to, gap.to ?? to); no++) {
    lines.push({ kind: "ctx", oldNo: no + gap.oldOffset, newNo: no, text: text[no - 1] ?? "" });
  }
  return lines;
}

/** How much of a gap is revealed: lines after the hunk above it, and before the hunk below it. */
export interface Revealed {
  top: number;
  bottom: number;
}

/** What a gap shows: revealed lines at its top and bottom, and how many stay hidden between. */
export function revealGap(file: FileChange, gap: Gap, revealed: Revealed) {
  const size = gapSize(gap);
  if (size === null || !canReveal(file)) return { top: [] as CodeLine[], bottom: [] as CodeLine[], hidden: size };
  const top = Math.min(revealed.top, size);
  const bottom = Math.min(revealed.bottom, size - top);
  return {
    top: gapLines(file, gap, gap.from, gap.from + top - 1),
    bottom: gapLines(file, gap, gap.to! - bottom + 1, gap.to!),
    hidden: size - top - bottom,
  };
}

/** Every line of the file, changes included: the whole-file view. */
export function wholeFileLines(file: FileChange): CodeLine[] {
  return fileSegments(file).flatMap((segment) =>
    segment.kind === "hunk"
      ? parsePatch(segment.hunk)
      : gapLines(file, segment.gap, segment.gap.from, segment.gap.to ?? 0)
  );
}
