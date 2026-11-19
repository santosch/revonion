import { isTranslationPath, type FileChange, type HarmlessProof, type HunkRole } from "@revonion/schema";

// Deterministic facts about changed files. Nothing here guesses: a proof is only given when the
// file's path or git itself establishes it.

const LOCKFILES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "Cargo.lock",
  "Gemfile.lock",
  "composer.lock",
  "poetry.lock",
  "uv.lock",
  "Pipfile.lock",
  "go.sum",
  "flake.lock",
  "mix.lock",
  "pubspec.lock",
]);

const TEST = [
  /(^|\/)(test|tests|__tests__|__mocks__|spec|specs|e2e)\//,
  /\.(test|spec)\.[cm]?[jt]sx?$/,
  /_test\.(go|py|rb|exs?)$/,
  /(^|\/)test_[^/]+\.py$/,
  /\.snap$/,
];

// Doc formats only, not everything in docs/: doc sites have code and config too.
const DOCS = [/\.(md|mdx|markdown|rst|adoc)$/i, /(^|\/)(LICENSE|NOTICE|AUTHORS|CHANGELOG)(\.(md|txt))?$/i];

const GENERATED = [
  /(^|\/)__generated__\//,
  /\.generated\.[a-z]+$/,
  /\.min\.(js|css)$/,
  /\.(pb|pb\.gw)\.go$/,
  /_pb2(_grpc)?\.pyi?$/,
  /\.g\.dart$/,
];

// Where whitespace carries meaning, a whitespace-only change is not a formatting change.
const WHITESPACE_SENSITIVE = [
  /\.(py|pyi|ya?ml|haml|pug|jade|slim|sass|styl|coffee|nim|fs|fsx|elm|mk)$/i,
  /(^|\/)(Makefile|GNUmakefile|Procfile)$/,
  /\.(md|mdx|rst)$/i,
];

export function isWhitespaceSensitive(path: string): boolean {
  return WHITESPACE_SENSITIVE.some((re) => re.test(path));
}

const CONFIG = [
  /(^|\/)package\.json$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /(^|\/)[^/]+\.config\.[cm]?[jt]s$/,
  /(^|\/)\.github\//,
  /(^|\/)(Dockerfile|Containerfile|Makefile|Procfile)$/,
  /\.(ya?ml|toml|ini)$/,
  /(^|\/)\.[^/]+rc(\.json)?$/,
  /(^|\/)\.env\.example$/,
];

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The role a file plays, from its path alone. */
export function roleFor(path: string): HunkRole {
  if (LOCKFILES.has(basename(path))) return "lockfile";
  if (GENERATED.some((re) => re.test(path))) return "generated";
  if (TEST.some((re) => re.test(path))) return "test";
  if (isTranslationPath(path)) return "translation";
  if (DOCS.some((re) => re.test(path))) return "docs";
  if (CONFIG.some((re) => re.test(path))) return "config";
  return "code";
}

/**
 * Why a file's change is harmless, if that can be proven:
 * - `rename-only`: git found the file moved with 100% similarity: the content is unchanged.
 * - `formatting-only`: only the amount of whitespace changed (`git diff -b`), in a language where
 *   that carries no meaning.
 * - `lockfile-only` / `generated-only` / `docs-only`: by what the file is. The dependency change
 *   behind a lockfile shows up in the manifest, which is reviewed on its own.
 */
export function proofFor(file: FileChange, whitespaceOnly: ReadonlySet<string>): HarmlessProof | null {
  if (file.status === "renamed" && file.additions === 0 && file.deletions === 0 && file.hunks.length === 0) {
    return "rename-only";
  }
  if (whitespaceOnly.has(file.path) && !isWhitespaceSensitive(file.path)) return "formatting-only";
  const role = roleFor(file.path);
  if (role === "lockfile") return "lockfile-only";
  if (role === "generated") return "generated-only";
  if (role === "docs") return "docs-only";
  return null;
}
