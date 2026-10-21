/** Languages the UI can highlight (and name in Markdown code fences). */
export const LANGUAGES = [
  "typescript",
  "tsx",
  "javascript",
  "jsx",
  "json",
  "css",
  "html",
  "markdown",
  "yaml",
  "sql",
  "python",
  "go",
  "rust",
  "java",
  "kotlin",
  "shellscript",
  "prisma",
  "graphql",
] as const;
export type Language = (typeof LANGUAGES)[number];

const ALIASES: Record<string, Language> = {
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

const isLanguage = (name: string): name is Language => (LANGUAGES as readonly string[]).includes(name);

/** The language of a file, from the bundle's hint or the file extension. */
export function languageFor(path: string, hint?: string): Language | null {
  for (const candidate of [hint, path.split(".").pop()]) {
    if (!candidate) continue;
    const name = candidate.toLowerCase();
    const resolved = ALIASES[name] ?? name;
    if (isLanguage(resolved)) return resolved;
  }
  return null;
}
