import type { FileChange } from "./bundle.ts";
import { isWhitespaceSensitive } from "./formatting.ts";

// Code a PR moves: removed in one place and added in another, as it was or nearly. Found from the
// diff alone, so the UI shows it as moved (and existing reviews get it too).

/** Lines of one hunk: old line numbers where code was removed, new ones where it was added. */
export interface MovedRange {
  /** The file's path on that side (its old path, for removed code of a file that moved). */
  path: string;
  hunkId: string;
  start: number;
  end: number;
}

export interface MovedBlock {
  /** Where the code was removed. */
  from: MovedRange;
  /** Where it was added. */
  to: MovedRange;
  /** Lines that changed on the way (removed or added without a match); 0 when it moved as it was. */
  changed: number;
}

/** Removed or added lines that follow each other in one hunk. */
interface Run {
  path: string;
  hunkId: string;
  /** The change (removed and added lines between unchanged ones) it is part of. */
  change: number;
  numbers: number[];
  /** The lines as moves first compare them: whitespace evened out, indentation aside. */
  keys: string[];
  /** The lines as they are. */
  texts: string[];
}

/** A line with the amount of whitespace evened out and trimmed: indentation aside. */
const evened = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * The lines of a moved block as moves compare them: the amount of whitespace doesn't count, nor indentation,
 * except where it means something (`indented`: Python, YAML…). There, each line's indentation against the line
 * before it in the block counts: a block moved to another depth as a whole still matches, a line moved into or
 * out of a block doesn't.
 */
export function moveKeys(texts: string[], indented: boolean): string[] {
  let last: number | null = null;
  return texts.map((text) => {
    const key = evened(text);
    if (!indented || key === "") return key;
    const indent = /^\s*/.exec(text)![0].length;
    const step = last === null ? 0 : indent - last;
    last = indent;
    // The step as signs, which don't count as words (see wordChars).
    return `${step < 0 ? "<".repeat(-step) : ">".repeat(step)}|${key}`;
  });
}

const wordChars = (key: string) => key.match(/\w/g)?.length ?? 0;

/** Tells lines that point to where code came from: they say something, and not in many places. */
type Distinctive = (key: string) => boolean;

/** The smallest move: lines in a row that match, enough of them distinctive, saying enough. */
const MIN_LINES = 3;
const MIN_DISTINCTIVE = 2;
const MIN_WORD_CHARS = 24;
/** A removed line found more often than this is boilerplate (a closing tag, a common call). */
const MAX_REPEATS = 2;
/** Lines that may change between two matching stretches of one moved block. */
const MAX_GAP = 3;
/** The share of a moved block's lines, on both sides, that must match. */
const MIN_MATCHED = 0.6;
/** Above this many changed lines, moves aren't looked for. */
const MAX_LINES = 60_000;

function runsOf(files: FileChange[]): { removed: Run[]; added: Run[] } {
  const removed: Run[] = [];
  const added: Run[] = [];
  let change = 0;
  for (const file of files) {
    for (const hunk of file.hunks) {
      let oldNo = hunk.oldStart;
      let newNo = hunk.newStart;
      let del: Run | null = null;
      let add: Run | null = null;
      for (const raw of hunk.patch.split("\n")) {
        if (raw.startsWith("\\")) continue;
        const sign = raw[0];
        const text = raw.slice(1);
        if (sign === "-") {
          if (!del) {
            if (!add) change++;
            del = { path: file.previousPath ?? file.path, hunkId: hunk.id, change, numbers: [], keys: [], texts: [] };
            removed.push(del);
          }
          del.numbers.push(oldNo++);
          del.keys.push(evened(text));
          del.texts.push(text);
        } else if (sign === "+") {
          if (!add) {
            if (!del) change++;
            add = { path: file.path, hunkId: hunk.id, change, numbers: [], keys: [], texts: [] };
            added.push(add);
          }
          add.numbers.push(newNo++);
          add.keys.push(evened(text));
          add.texts.push(text);
        } else {
          oldNo++;
          newNo++;
          del = null;
          add = null;
        }
      }
    }
  }
  return { removed, added };
}

/** Stretches of lines that match, as [index in a, index in b, length], in order (as difflib finds them). */
function matchingStretches(a: string[], b: string[]): [number, number, number][] {
  const inB = new Map<string, number[]>();
  for (const [j, key] of b.entries()) inB.set(key, [...(inB.get(key) ?? []), j]);
  const found: [number, number, number][] = [];
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  while (queue.length > 0) {
    const [alo, ahi, blo, bhi] = queue.pop()!;
    let best: [number, number, number] = [alo, blo, 0];
    let lengths = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>();
      for (const j of inB.get(a[i]!) ?? []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const length = (lengths.get(j - 1) ?? 0) + 1;
        next.set(j, length);
        if (length > best[2]) best = [i - length + 1, j - length + 1, length];
      }
      lengths = next;
    }
    const [i, j, length] = best;
    if (length === 0) continue;
    found.push(best);
    if (alo < i && blo < j) queue.push([alo, i, blo, j]);
    if (i + length < ahi && j + length < bhi) queue.push([i + length, ahi, j + length, bhi]);
  }
  return found.toSorted((x, y) => x[0] - y[0]);
}

interface Candidate {
  del: Run;
  add: Run;
  /** Indexes in the runs, inclusive. */
  delFrom: number;
  delTo: number;
  addFrom: number;
  addTo: number;
  matched: number;
}

/** Matching stretches close to each other, one after another on both sides, as one moved block each. */
function candidates(del: Run, add: Run, distinctive: Distinctive): Candidate[] {
  const out: Candidate[] = [];
  let chain: { stretches: [number, number, number][] } | null = null;
  // One stretch alone must be a move: lines in a row, enough of them distinctive, saying enough.
  const solid = ([i, , n]: [number, number, number]) => {
    const telling = del.keys.slice(i, i + n).filter(distinctive);
    return (
      n >= MIN_LINES &&
      telling.length >= MIN_DISTINCTIVE &&
      telling.reduce((sum, key) => sum + wordChars(key), 0) >= MIN_WORD_CHARS
    );
  };
  const close = (stretches: [number, number, number][]) => {
    const [first] = stretches;
    const last = stretches.at(-1)!;
    if (!first || !stretches.some(solid)) return;
    const candidate = {
      del,
      add,
      delFrom: first[0],
      delTo: last[0] + last[2] - 1,
      addFrom: first[1],
      addTo: last[1] + last[2] - 1,
      matched: stretches.reduce((sum, [, , n]) => sum + n, 0),
    };
    const span = Math.max(candidate.delTo - candidate.delFrom, candidate.addTo - candidate.addFrom) + 1;
    if (candidate.matched >= MIN_MATCHED * span) out.push(candidate);
  };
  for (const stretch of matchingStretches(del.keys, add.keys)) {
    const last = chain?.stretches.at(-1);
    const fits =
      last &&
      stretch[0] - (last[0] + last[2]) <= MAX_GAP &&
      stretch[1] - (last[1] + last[2]) >= 0 &&
      stretch[1] - (last[1] + last[2]) <= MAX_GAP;
    if (chain && fits) chain.stretches.push(stretch);
    else {
      if (chain) close(chain.stretches);
      chain = { stretches: [stretch] };
    }
  }
  if (chain) close(chain.stretches);
  return out;
}

/**
 * The code a PR moves: removed lines that come back elsewhere (another file, or another place of
 * the same one), as they were or with a few lines changed. Indentation doesn't count. Each removed
 * and added line is part of one move at most; a line changed in place isn't a move.
 */
export function movedBlocks(files: FileChange[]): MovedBlock[] {
  const { removed, added } = runsOf(files);
  const lines = [...removed, ...added].reduce((sum, run) => sum + run.keys.length, 0);
  if (lines > MAX_LINES) return [];

  const repeats = new Map<string, number>();
  for (const run of removed) for (const key of run.keys) repeats.set(key, (repeats.get(key) ?? 0) + 1);
  const distinctive: Distinctive = (key) => wordChars(key) >= 4 && (repeats.get(key) ?? 0) <= MAX_REPEATS;

  // Only runs that share distinctive lines are compared.
  const removedWith = new Map<string, Set<Run>>();
  for (const run of removed) {
    for (const key of run.keys) {
      if (distinctive(key)) removedWith.set(key, (removedWith.get(key) ?? new Set()).add(run));
    }
  }
  const found: Candidate[] = [];
  for (const add of added) {
    const shared = new Map<Run, number>();
    for (const key of new Set(add.keys.filter(distinctive))) {
      for (const del of removedWith.get(key) ?? []) shared.set(del, (shared.get(del) ?? 0) + 1);
    }
    for (const [del, count] of shared) {
      if (count >= MIN_DISTINCTIVE && del.change !== add.change) found.push(...candidates(del, add, distinctive));
    }
  }

  // The largest moves first; a line belongs to one move.
  const used = new Set<string>();
  const moves: MovedBlock[] = [];
  for (const c of found.toSorted((x, y) => y.matched - x.matched)) {
    const delKeys = c.del.numbers.slice(c.delFrom, c.delTo + 1).map((no) => `old:${c.del.hunkId}:${no}`);
    const addKeys = c.add.numbers.slice(c.addFrom, c.addTo + 1).map((no) => `new:${c.add.hunkId}:${no}`);
    if ([...delKeys, ...addKeys].some((key) => used.has(key))) continue;
    for (const key of [...delKeys, ...addKeys]) used.add(key);
    // Where indentation means something, the block's lines are compared again with it, from the
    // block's own first line: a line that changed depth on the way changed.
    const sensitive = isWhitespaceSensitive(c.del.path) || isWhitespaceSensitive(c.add.path);
    const matched = sensitive
      ? matchingStretches(
          moveKeys(c.del.texts.slice(c.delFrom, c.delTo + 1), true),
          moveKeys(c.add.texts.slice(c.addFrom, c.addTo + 1), true)
        ).reduce((sum, [, , n]) => sum + n, 0)
      : c.matched;
    moves.push({
      from: { path: c.del.path, hunkId: c.del.hunkId, start: c.del.numbers[c.delFrom]!, end: c.del.numbers[c.delTo]! },
      to: { path: c.add.path, hunkId: c.add.hunkId, start: c.add.numbers[c.addFrom]!, end: c.add.numbers[c.addTo]! },
      changed: c.delTo - c.delFrom + 1 - matched + (c.addTo - c.addFrom + 1 - matched),
    });
  }
  return moves;
}
