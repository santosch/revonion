import { hunkLines, type FileChange } from "@revonion/schema";

// Where the diff shows names: the lines of the new file its hunks show (added and unchanged), and
// the identifiers on them that aren't in a string or a comment.

/** The new file's lines the hunks show, by number (1-based). */
export function shownLines(file: FileChange): number[] {
  return file.hunks.flatMap((hunk) =>
    hunkLines(hunk).flatMap((line) => (line.newNo === undefined ? [] : [line.newNo]))
  );
}

/** An identifier on a line: where it starts (0-based, UTF-16) and how long it is. */
export interface Spot {
  column: number;
  length: number;
}

/**
 * The identifiers of a line of C-like code (TypeScript, JavaScript), outside strings and
 * comments. `inComment` says whether the line starts inside a block comment; the result says
 * whether the next one does. Template literals are taken as strings, their `${…}` too.
 */
export function identifiersOf(line: string, inComment = false): { spots: Spot[]; inComment: boolean } {
  const spots: Spot[] = [];
  let i = 0;
  let comment = inComment;
  while (i < line.length) {
    if (comment) {
      const end = line.indexOf("*/", i);
      if (end < 0) return { spots, inComment: true };
      i = end + 2;
      comment = false;
      continue;
    }
    const char = line[i]!;
    if (char === "/" && line[i + 1] === "/") break;
    if (char === "/" && line[i + 1] === "*") {
      comment = true;
      i += 2;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      i++;
      while (i < line.length && line[i] !== char) i += line[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (START.test(char) && (i === 0 || !PART.test(line[i - 1]!))) {
      let end = i + 1;
      while (end < line.length && PART.test(line[end]!)) end++;
      // A number's letters (1e5, 0x1f) aren't names: those start after a digit, which the check above rules out.
      if (!KEYWORDS.has(line.slice(i, end))) spots.push({ column: i, length: end - i });
      i = end;
      continue;
    }
    i++;
  }
  return { spots, inComment: comment };
}

/** What a name starts with and goes on with: letters of any script, `_` and `$`. */
const START = /[\p{ID_Start}_$]/u;
const PART = /[\p{ID_Continue}$\u200c\u200d]/u;

const KEYWORDS = new Set(
  (
    "abstract as async await break case catch class const continue debugger default delete do else enum export " +
    "extends false finally for from function if implements import in instanceof interface let new null of package " +
    "private protected public readonly return satisfies static super switch this throw true try type typeof " +
    "undefined var void while with yield keyof infer declare namespace module get set is asserts unique accessor " +
    "override out"
  ).split(" ")
);
