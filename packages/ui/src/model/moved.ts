import { isWhitespaceSensitive, moveKeys, type MovedBlock } from "@revonion/schema";
import { parsePatch, type CodeLine } from "./diff";
import type { ReviewModel } from "./review-model";

// A hunk's lines with the code it moves taken out: where code arrives from elsewhere, and where
// it leaves for elsewhere, each one part the diff can fold.

export type MovedPart =
  | { kind: "lines"; lines: CodeLine[] }
  | {
      kind: "moved";
      move: MovedBlock;
      /** "to": the code arrives here; "from": it leaves from here. */
      side: "to" | "from";
      /** The lines as the diff has them: added here, or removed here. */
      lines: CodeLine[];
      /**
       * For code that arrives changed: its own diff against where it came from (unchanged lines as
       * context); null when it arrives as it was, or leaves.
       */
      changes: CodeLine[] | null;
    };

/** Above this many line pairs, a moved block's own diff isn't worked out. */
const MAX_PAIRS = 250_000;

/** The removed lines `from` names, as its hunk has them. */
function originLines(model: ReviewModel, move: MovedBlock): CodeLine[] {
  const ref = model.hunkById.get(move.from.hunkId);
  if (!ref) return [];
  return parsePatch(ref.hunk).filter(
    (l) => l.kind === "del" && l.oldNo !== undefined && l.oldNo >= move.from.start && l.oldNo <= move.from.end
  );
}

/**
 * What changed between the removed lines (from the file at `from`) and the added ones (in the file at
 * `to`), by the longest run of lines they share, compared as moves compare them.
 */
export function movedChanges(before: CodeLine[], after: CodeLine[], from: string, to: string): CodeLine[] | null {
  if (before.length * after.length > MAX_PAIRS) return null;
  const indented = isWhitespaceSensitive(from) || isWhitespaceSensitive(to);
  const a = moveKeys(
    before.map((l) => l.text),
    indented
  );
  const b = moveKeys(
    after.map((l) => l.text),
    indented
  );
  // lengths[i][j]: the longest common lines of a[i..] and b[j..].
  const lengths = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i]![j] = a[i] === b[j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
    }
  }
  const out: CodeLine[] = [];
  let i = 0;
  let j = 0;
  const removed = (line: CodeLine): CodeLine => ({ kind: "del", text: line.text, key: `moved:${from}:${line.oldNo}` });
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      const { newNo, text } = after[j]!;
      out.push({ kind: "ctx", text, ...(newNo === undefined ? {} : { newNo }) });
      i++;
      j++;
    } else if (i < a.length && (j === b.length || lengths[i + 1]![j]! >= lengths[i]![j + 1]!)) {
      out.push(removed(before[i++]!));
    } else {
      out.push(after[j++]!);
    }
  }
  return out;
}

/** A hunk's lines, with the code it moves (in or out) as parts of their own. */
export function withMoves(model: ReviewModel, hunkId: string, lines: CodeLine[]): MovedPart[] {
  const moves = model.movesByHunk.get(hunkId) ?? [];
  if (moves.length === 0) return [{ kind: "lines", lines }];
  const parts: MovedPart[] = [];
  const inMove = (line: CodeLine) =>
    moves.find((m) =>
      line.kind === "add"
        ? m.to.hunkId === hunkId && line.newNo! >= m.to.start && line.newNo! <= m.to.end
        : line.kind === "del" && m.from.hunkId === hunkId && line.oldNo! >= m.from.start && line.oldNo! <= m.from.end
    );
  for (const line of lines) {
    const move = inMove(line);
    const last = parts.at(-1);
    if (!move) {
      if (last?.kind === "lines") last.lines.push(line);
      else parts.push({ kind: "lines", lines: [line] });
    } else if (last?.kind === "moved" && last.move === move) {
      last.lines.push(line);
    } else {
      parts.push({ kind: "moved", move, side: line.kind === "add" ? "to" : "from", lines: [line], changes: null });
    }
  }
  for (const part of parts) {
    if (part.kind === "moved" && part.side === "to" && part.move.changed > 0) {
      part.changes = movedChanges(originLines(model, part.move), part.lines, part.move.from.path, part.move.to.path);
    }
  }
  return parts;
}
