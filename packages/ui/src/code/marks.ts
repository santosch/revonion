// Marks on a line of code: a stretch of it (a declared name) shown as something of its own.

/** A stretch of a line, by character: from `start` up to (not with) `end`. */
export interface Stretch {
  start: number;
  end: number;
}

/** Where `name` stands on a line as a whole word, the first time; null if it doesn't. */
export function nameOnLine(text: string, name: string): Stretch | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`).exec(text);
  return match ? { start: match.index, end: match.index + name.length } : null;
}

/**
 * A line's pieces (its highlighted tokens) cut where a stretch starts and ends: those before it,
 * in it and after it. A token across an edge is cut in two, both halves keeping its look.
 */
export function cutAt<T extends { content: string }>(pieces: T[], { start, end }: Stretch): [T[], T[], T[]] {
  const parts: [T[], T[], T[]] = [[], [], []];
  let at = 0;
  for (const piece of pieces) {
    const from = at;
    at += piece.content.length;
    const edges = [from, Math.min(Math.max(start, from), at), Math.min(Math.max(end, from), at), at];
    for (const part of [0, 1, 2] as const) {
      const content = piece.content.slice(edges[part]! - from, edges[part + 1]! - from);
      if (content) parts[part].push({ ...piece, content });
    }
  }
  return parts;
}
