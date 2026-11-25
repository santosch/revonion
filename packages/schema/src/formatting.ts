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

// Where `(x,)` is a tuple of one, not `(x)` with a formatter's comma.
const ONE_TUPLES = /\.rs$/i;

// Where `${` inside a string starts a template string's placeholder.
const TEMPLATES = /\.([cm]?[jt]sx?|vue|svelte)$/i;

/**
 * A line with the amount of whitespace evened out, as `git diff -b` sees it, and trimmed. Inside a
 * string on the line, whitespace is the string's content and stays as it is; a quote that isn't
 * closed (an apostrophe in a comment) keeps the rest of the line as it is, which only errs towards
 * a real change.
 */
function even(line: string): string {
  let out = "";
  let quote: string | null = null;
  let space = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote !== null) {
      out += c;
      if (c === "\\" && i + 1 < line.length) out += line[++i];
      else if (c === quote) quote = null;
      continue;
    }
    if (/\s/.test(c)) {
      space = true;
      continue;
    }
    if (space && out !== "") out += " ";
    space = false;
    out += c;
    if (c === '"' || c === "'" || c === "`") quote = c;
  }
  return out;
}

/**
 * Whether the bracketed list a `)` closes at the end of the text holds one item: then a trailing
 * comma may be what makes it a tuple (`(x,)` in Rust and Python), not a formatter's.
 */
function oneItem(text: string): boolean {
  let depth = 0;
  // From before the trailing comma back to the bracket the `)` closes.
  for (let i = text.length - 2; i >= 0; i--) {
    const c = text[i]!;
    if (c === ")" || c === "]" || c === "}") depth++;
    else if (c === "(" || c === "[" || c === "{") {
      if (depth === 0) return c === "(";
      depth--;
    } else if (c === "," && depth === 0) return false;
  }
  return true;
}

/**
 * Whether a line is part of a string over several lines, or opens or closes one: whitespace and
 * breaks there are the string's content. An odd number of backticks or a triple quote opens or
 * closes one; in JavaScript and TypeScript, `${` without a backtick is inside a template string.
 */
const inLongString = (text: string, templates: boolean) =>
  (text.match(/`/g)?.length ?? 0) % 2 === 1 ||
  /"""|'''/.test(text) ||
  (templates && text.includes("${") && !text.includes("`"));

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
function canonical(lines: string[], trailingCommas: boolean, tuples: boolean): string {
  let text = "";
  let previous: string | undefined;
  for (const line of lines.map(even).filter((l) => l !== "")) {
    if (previous === undefined) text = line;
    else {
      const glue = join(previous, line);
      // A comma a formatter adds before a closing bracket on its own line means nothing, except
      // the one of a tuple with one item (in Rust).
      if (
        glue !== null &&
        trailingCommas &&
        text.endsWith(",") &&
        /^[)\]}]/.test(line) &&
        !(tuples && line.startsWith(")") && oneItem(text))
      )
        text = text.slice(0, -1);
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
  const templates = TEMPLATES.test(path);
  for (const raw of hunk.patch.split("\n")) {
    if (raw.startsWith("\\")) continue; // "\ No newline at end of file"
    const sign = raw[0];
    const text = raw.slice(1);
    if (sign === "+" || sign === "-") changes++;
    // Lines inside a string over several lines carry their whitespace and breaks into the string:
    // where the hunk shows one (in a changed line or its context), nothing in it is only formatting.
    if ((sign === "+" || sign === "-" || sign === " ") && inLongString(text, templates)) return false;
    if (sign !== "+") before.push(sign === "-" || sign === " " ? text : raw);
    if (sign !== "-") after.push(sign === "+" || sign === " " ? text : raw);
  }
  if (changes === 0) return false;
  const commas = !NO_TRAILING_COMMA.test(path);
  const tuples = ONE_TUPLES.test(path);
  return canonical(before, commas, tuples) === canonical(after, commas, tuples);
}
