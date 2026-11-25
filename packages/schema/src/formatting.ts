import type { Hunk } from "./bundle.ts";

// Changes that only reformat: proven from the diff alone, for the engine (which leaves their code
// out of the analysis) and the UI (which folds them). Conservative: anything a formatter wouldn't
// do, or that might mean something, counts as a real change.

// Where whitespace carries meaning, a whitespace-only change is not a formatting change.
const WHITESPACE_SENSITIVE = [
  /\.(py|pyi|ya?ml|haml|pug|jade|slim|sass|styl|coffee|nim|fs|fsx|elm|mk)$/i,
  /(^|\/)(Makefile|GNUmakefile|Procfile)$/,
  /\.(md|mdx|rst)$/i,
];

export function isWhitespaceSensitive(path: string): boolean {
  return WHITESPACE_SENSITIVE.some((re) => re.test(path));
}

// Where a trailing comma before a closing bracket isn't allowed or is dropped silently.
const NO_TRAILING_COMMA = /\.(json|css|scss|less)$/i;

/** A line with the amount of whitespace evened out, as `git diff -b` sees it, and trimmed. */
const even = (line: string) => line.replace(/\s+/g, " ").trim();

// A comment could swallow what a joined line brings along: lines with one keep their break.
const COMMENT = /\/\/|#|(^|\s)--\s/;

/**
 * How two lines join when a formatter's line break between them goes away: "" or " " where the
 * break can't mean anything (inside brackets, after a comma or an operator, before a chained
 * call), null where it might.
 */
function join(before: string, after: string): "" | " " | null {
  if (COMMENT.test(before)) return null;
  if (/[([]$/.test(before) || /^[)\]]/.test(after)) return "";
  if (/^(\?\.|\.(?!\.))/.test(after)) return "";
  if (/\{$/.test(before) || /^\}/.test(after)) return " ";
  if (/(,|=|=>|&&|\|\||\?|:)$/.test(before)) return " ";
  if (/^(&&|\|\||\?\s|:\s)/.test(after)) return " ";
  return null;
}

/** One side of a hunk, as one text: whitespace evened out, blank lines dropped, formatter breaks joined. */
function canonical(lines: string[], trailingCommas: boolean): string {
  let text = "";
  let previous: string | undefined;
  for (const line of lines.map(even).filter((l) => l !== "")) {
    if (previous === undefined) text = line;
    else {
      const glue = join(previous, line);
      // A comma a formatter adds before a closing bracket on its own line means nothing.
      if (glue !== null && trailingCommas && text.endsWith(",") && /^[)\]}]/.test(line)) text = text.slice(0, -1);
      text += (glue ?? "\n") + line;
    }
    previous = line;
  }
  return text;
}

/**
 * Whether a hunk only reformats: what it removes and what it adds differ only in the amount of
 * whitespace, blank lines, and line breaks a formatter moves (inside brackets, after commas and
 * operators, before chained calls), with a trailing comma before a closing bracket. Never in
 * languages where whitespace means something, nor where a multi-line string might change.
 */
export function isFormattingOnly(hunk: Pick<Hunk, "patch">, path: string): boolean {
  if (isWhitespaceSensitive(path)) return false;
  const before: string[] = [];
  const after: string[] = [];
  let changes = 0;
  for (const raw of hunk.patch.split("\n")) {
    if (raw.startsWith("\\")) continue; // "\ No newline at end of file"
    const sign = raw[0];
    const text = raw.slice(1);
    if (sign === "+" || sign === "-") {
      changes++;
      // A line inside a multi-line string carries its whitespace and breaks into the string.
      if ((text.match(/`/g)?.length ?? 0) % 2 === 1 || /"""|'''/.test(text)) return false;
    }
    if (sign !== "+") before.push(sign === "-" || sign === " " ? text : raw);
    if (sign !== "-") after.push(sign === "+" || sign === " " ? text : raw);
  }
  if (changes === 0) return false;
  const commas = !NO_TRAILING_COMMA.test(path);
  return canonical(before, commas) === canonical(after, commas);
}
