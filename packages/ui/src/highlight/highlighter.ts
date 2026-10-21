import type { HighlighterCore, LanguageRegistration } from "shiki/core";
import type { CodeLine } from "../model/diff";

// Syntax highlighting with Shiki's JavaScript regex engine (no WASM). Languages load on demand,
// so a review only pays for the languages it contains.

type LangModule = Promise<{ default: LanguageRegistration[] }>;

const LANGUAGES: Record<string, () => LangModule> = {
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  shellscript: () => import("shiki/langs/shellscript.mjs"),
  prisma: () => import("shiki/langs/prisma.mjs"),
  graphql: () => import("shiki/langs/graphql.mjs"),
};

const ALIASES: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  md: "markdown",
  yml: "yaml",
  py: "python",
  rs: "rust",
  kt: "kotlin",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  gql: "graphql",
};

/** The Shiki language for a file, from the bundle's hint or the file extension. */
export function languageFor(path: string, hint?: string): string | null {
  for (const candidate of [hint, path.split(".").pop()]) {
    if (!candidate) continue;
    const name = candidate.toLowerCase();
    const resolved = ALIASES[name] ?? name;
    if (resolved in LANGUAGES) return resolved;
  }
  return null;
}

export interface Token {
  content: string;
  offset: number;
  style?: Record<string, string>;
}

let highlighter: Promise<HighlighterCore> | null = null;

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, light, dark] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
      import("shiki/themes/github-light.mjs"),
      import("shiki/themes/github-dark.mjs"),
    ]);
    return createHighlighterCore({
      themes: [light.default, dark.default],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
  })();
  return highlighter;
}

const cache = new Map<string, Promise<Token[][] | null>>();

/**
 * Tokenizes code into lines of tokens. Each token carries both theme colours as CSS variables;
 * the stylesheet picks one. Results are cached, so the same promise can be passed to `use()`.
 */
export function tokenize(code: string, lang: string): Promise<Token[][] | null> {
  const key = `${lang}\u0000${code}`;
  let result = cache.get(key);
  if (!result) {
    result = (async () => {
      const load = LANGUAGES[lang];
      if (!load) return null;
      try {
        const shiki = await getHighlighter();
        if (!shiki.getLoadedLanguages().includes(lang)) await shiki.loadLanguage((await load()).default);
        const { tokens } = shiki.codeToTokens(code, {
          lang,
          themes: { light: "github-light", dark: "github-dark" },
          defaultColor: false,
        });
        return tokens.map((line) =>
          line.map((t) => ({ content: t.content, offset: t.offset, ...(t.htmlStyle ? { style: t.htmlStyle } : {}) }))
        );
      } catch {
        return null; // Highlighting is a nicety; plain code is always fine.
      }
    })();
    cache.set(key, result);
  }
  return result;
}

/** The two versions of a file a diff was made from, when the bundle includes them. */
export interface FileSources {
  baseContent?: string | undefined;
  headContent?: string | undefined;
}

const diffCache = new WeakMap<FileSources, Map<string, Promise<Token[][] | null>>>();

const lineText = (tokens: Token[] | undefined) => tokens?.map((t) => t.content).join("");

/**
 * Tokenizes diff lines in the context of their whole file, so a hunk that starts inside a comment
 * or string is still highlighted correctly: added and context lines come from the new file,
 * removed lines from the old one. Lines the file can't provide (no content in the bundle, or it
 * doesn't match) are tokenized from the hunk alone. Cached per file and line range, so the same
 * promise can be passed to `use()`.
 */
export function tokenizeDiff(file: FileSources, lines: CodeLine[], lang: string): Promise<Token[][] | null> {
  let perFile = diffCache.get(file);
  if (!perFile) diffCache.set(file, (perFile = new Map<string, Promise<Token[][] | null>>()));
  const key = `${lang}\u0000${lines.map((l) => `${l.kind}:${l.oldNo ?? ""}:${l.newNo ?? ""}`).join(",")}`;
  let result = perFile.get(key);
  if (!result) {
    result = (async () => {
      const [base, head] = await Promise.all([
        file.baseContent === undefined ? null : tokenize(file.baseContent, lang),
        file.headContent === undefined ? null : tokenize(file.headContent, lang),
      ]);
      const fromFile = lines.map((line) => {
        const tokens = line.kind === "del" ? base?.[line.oldNo! - 1] : head?.[(line.newNo ?? 0) - 1];
        return lineText(tokens) === line.text ? tokens : undefined;
      });
      if (fromFile.every(Boolean)) return fromFile as Token[][];
      const alone = await tokenize(lines.map((l) => l.text).join("\n"), lang);
      return alone ? fromFile.map((tokens, i) => tokens ?? alone[i] ?? []) : null;
    })();
    perFile.set(key, result);
  }
  return result;
}
