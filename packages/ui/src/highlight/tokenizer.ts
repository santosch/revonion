import type { HighlighterCore, LanguageRegistration } from "shiki/core";
import type { Language } from "../model/language";

// Syntax highlighting with Shiki's JavaScript regex engine (no WASM). Languages load on demand,
// so a review only pays for the languages it contains. This runs in the highlighting worker
// (see highlighter.ts); tokenizing a big file takes a while and must not block the page.

type LangModule = Promise<{ default: LanguageRegistration[] }>;

const LOADERS: Record<Language, () => LangModule> = {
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

/**
 * Tokenizes code into lines of tokens, or null when it can't. Each token carries both theme
 * colours as CSS variables; the stylesheet picks one.
 */
export async function tokenizeCode(code: string, lang: Language): Promise<Token[][] | null> {
  try {
    const shiki = await getHighlighter();
    if (!shiki.getLoadedLanguages().includes(lang)) await shiki.loadLanguage((await LOADERS[lang]()).default);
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
}
