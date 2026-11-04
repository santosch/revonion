import type { CodeLine } from "../model/diff";
import type { Language } from "../model/language";
import type { Token } from "./tokenizer";
import { hurry, tokenizeInWorker } from "./worker-client";

export type { Token } from "./tokenizer";

// Highlighted code for the views. Tokenizing runs in a worker (worker-client.ts), so code shows as
// plain text first and gets its colours when they're ready. Results are kept while the page is
// open: code shown again has its colours at once.

export type Tokens = Token[][] | null;

const settled = new WeakMap<Promise<Tokens>, Tokens>();

function track(promise: Promise<Tokens>): Promise<Tokens> {
  void promise.then((tokens) => settled.set(promise, tokens));
  return promise;
}

/** The tokens of a promise from this module once it has settled; undefined before. */
export const settledTokens = (promise: Promise<Tokens>): Tokens | undefined => settled.get(promise);

const cache = new Map<string, Promise<Tokens>>();

/**
 * Tokenizes code into lines of tokens (null when it can't). Each token carries both theme colours
 * as CSS variables; the stylesheet picks one. The same code gets the same promise; `onScreen`
 * moves it ahead of code that isn't.
 */
export function tokenize(code: string, lang: Language, onScreen = false): Promise<Tokens> {
  const key = `${lang}\u0000${code}`;
  const cached = cache.get(key);
  if (cached) {
    if (onScreen) hurry(code, lang);
    return cached;
  }
  const result = track(tokenizeInWorker(code, lang, onScreen));
  cache.set(key, result);
  return result;
}

/** The two versions of a file a diff was made from, when the bundle includes them. */
export interface FileSources {
  baseContent?: string | undefined;
  headContent?: string | undefined;
}

const diffCache = new WeakMap<FileSources, Map<string, Promise<Tokens>>>();

const lineText = (tokens: Token[] | undefined) => tokens?.map((t) => t.content).join("");

/** Each side of a hunk as code of its own: the old side (context and removed lines), and the new. */
function sides(lines: CodeLine[]) {
  const old = lines.flatMap((l, i) => (l.kind === "add" ? [] : [i]));
  const now = lines.flatMap((l, i) => (l.kind === "del" ? [] : [i]));
  const text = (indexes: number[]) => indexes.map((i) => lines[i]!.text).join("\n");
  return { old, now, oldText: text(old), newText: text(now) };
}

/**
 * Tokenizes diff lines in the context of their whole file, so a hunk that starts inside a comment
 * or string is still highlighted correctly: added and context lines come from the new file,
 * removed lines from the old one. Lines the file can't provide (no content in the bundle, or it
 * doesn't match) are tokenized from the hunk, each side on its own. Cached per file and line
 * range; `onScreen` as for `tokenize`.
 */
export function tokenizeDiff(file: FileSources, lines: CodeLine[], lang: Language, onScreen = false): Promise<Tokens> {
  const base = file.baseContent === undefined ? null : tokenize(file.baseContent, lang, onScreen);
  const head = file.headContent === undefined ? null : tokenize(file.headContent, lang, onScreen);
  // Without a version of the file, its lines come from the hunk: ask for them now, at this urgency.
  const fromHunk =
    (!head && lines.some((l) => l.kind !== "del")) || (!base && lines.some((l) => l.kind !== "add"))
      ? sides(lines)
      : null;
  if (fromHunk) {
    void tokenize(fromHunk.oldText, lang, onScreen);
    void tokenize(fromHunk.newText, lang, onScreen);
  }

  let perFile = diffCache.get(file);
  if (!perFile) diffCache.set(file, (perFile = new Map<string, Promise<Tokens>>()));
  const key = `${lang}\u0000${lines.map((l) => `${l.kind}:${l.oldNo ?? ""}:${l.newNo ?? ""}`).join(",")}`;
  let result = perFile.get(key);
  if (!result) {
    result = track(
      (async () => {
        const [baseTokens, headTokens] = await Promise.all([base, head]);
        const fromFile = lines.map((line) => {
          const tokens = line.kind === "del" ? baseTokens?.[line.oldNo! - 1] : headTokens?.[(line.newNo ?? 0) - 1];
          return lineText(tokens) === line.text ? tokens : undefined;
        });
        if (fromFile.every(Boolean)) return fromFile as Token[][];
        const { old, now, oldText, newText } = fromHunk ?? sides(lines);
        const [oldTokens, newTokens] = await Promise.all([tokenize(oldText, lang), tokenize(newText, lang)]);
        if (!oldTokens || !newTokens) return null;
        const bySide = new Map<number, Token[]>();
        old.forEach((line, k) => bySide.set(line, oldTokens[k] ?? []));
        now.forEach((line, k) => bySide.set(line, newTokens[k] ?? []));
        return fromFile.map((tokens, i) => tokens ?? bySide.get(i) ?? []);
      })()
    );
    perFile.set(key, result);
  }
  return result;
}
