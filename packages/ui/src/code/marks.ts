import type { ReactNode } from "react";

// Marks on a line of code: stretches of it shown as something of their own (a name that says what
// it is), and things put between its characters (an inferred type after a name).

/** A stretch of a line, by character: from `start` up to (not with) `end`. */
export interface Stretch {
  start: number;
  end: number;
}

/** A stretch wrapped in an element of its own. */
export interface Decoration extends Stretch {
  wrap: (content: ReactNode, key: string) => ReactNode;
}

/** Something shown before the character at `at` (at the line's length: after its end). */
export interface Insert {
  at: number;
  node: (key: string) => ReactNode;
}

/** Where `name` stands on a line as a whole word, the first time; null if it doesn't. */
export function nameOnLine(text: string, name: string): Stretch | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`).exec(text);
  return match ? { start: match.index, end: match.index + name.length } : null;
}

/**
 * A line's pieces (its highlighted tokens) with decorations and inserts: tokens are cut at their
 * edges, each half keeping its look. Decorations that overlap one before them are left out.
 * `show` renders a run of pieces.
 */
export function decorate<T extends { content: string }>(
  pieces: T[],
  decorations: Decoration[],
  inserts: Insert[],
  show: (part: T[], key: string) => ReactNode
): ReactNode[] {
  const marks: Decoration[] = [];
  for (const decoration of decorations.toSorted((a, b) => a.start - b.start)) {
    if (decoration.end > decoration.start && decoration.start >= (marks.at(-1)?.end ?? 0)) marks.push(decoration);
  }
  const at = inserts.toSorted((a, b) => a.at - b.at);
  const cuts = [...new Set([...marks.flatMap((m) => [m.start, m.end]), ...at.map((i) => i.at)])].toSorted(
    (a, b) => a - b
  );

  // The pieces cut at every edge, each with where it starts.
  const cut: { piece: T; from: number }[] = [];
  let offset = 0;
  for (const piece of pieces) {
    const end = offset + piece.content.length;
    let from = offset;
    for (const edge of cuts) {
      if (edge <= from || edge >= end) continue;
      cut.push({ piece: { ...piece, content: piece.content.slice(from - offset, edge - offset) }, from });
      from = edge;
    }
    if (from < end) cut.push({ piece: { ...piece, content: piece.content.slice(from - offset) }, from });
    offset = end;
  }

  const nodes: ReactNode[] = [];
  let run: T[] = [];
  let runKey = "";
  const flush = () => {
    if (run.length > 0) nodes.push(show(run, `t${runKey}`));
    run = [];
  };
  let insert = 0;
  let mark = 0;
  for (let i = 0; i < cut.length;) {
    const { from } = cut[i]!;
    while (insert < at.length && at[insert]!.at <= from) {
      flush();
      nodes.push(at[insert]!.node(`i${insert}`));
      insert++;
    }
    while (mark < marks.length && marks[mark]!.end <= from) mark++;
    const current = marks[mark];
    if (current && current.start <= from) {
      flush();
      const inside: T[] = [];
      while (i < cut.length && cut[i]!.from < current.end) inside.push(cut[i++]!.piece);
      nodes.push(current.wrap(show(inside, `m${mark}`), `m${mark}`));
      mark++;
      continue;
    }
    if (run.length === 0) runKey = String(from);
    run.push(cut[i++]!.piece);
  }
  flush();
  for (; insert < at.length; insert++) nodes.push(at[insert]!.node(`i${insert}`));
  return nodes;
}
