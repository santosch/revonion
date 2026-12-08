import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { linkWorkspacePackages } from "./workspace.ts";

/**
 * A language Revonion can ask a language server about: which files it covers, and how its server
 * starts. A server must only read the checkout, never run anything of it (no build scripts, no
 * plugins from the project, no installs).
 */
export interface LanguagePlugin {
  /** Shown in progress and in the bundle, e.g. "TypeScript". */
  language: string;
  /** Whether a file of the PR is one for this server. */
  covers: (path: string) => boolean;
  /** The LSP language id of a file it covers. */
  languageId: (path: string) => string;
  /** How to start the server, and its name and version; null when it isn't installed. */
  find: () => Promise<{ command: string; args: string[]; server: string } | null>;
  /** Settings the server asks for (workspace/configuration), and gets on start. */
  settings?: unknown;
  /**
   * Readies a checkout without installed dependencies before the server starts (links only, never
   * runs anything); returns what undoes it.
   */
  prepare?: (root: string) => Promise<() => Promise<void>>;
}

const require = createRequire(import.meta.url);

/**
 * TypeScript and JavaScript, with tsrs (TypeScript's compiler and language server, ported to
 * Rust): fast, and light on memory. It runs external code only when told to (`--runExternalCode`),
 * which it isn't here; tsconfig plugins are ignored.
 */
export const typescript: LanguagePlugin = {
  language: "TypeScript",
  covers: (path) => /\.([cm]?[jt]sx?)$/i.test(path) && !/\.d\.[cm]?ts$/i.test(path),
  languageId: (path) =>
    /\.[cm]?tsx$/i.test(path)
      ? "typescriptreact"
      : /\.[cm]?ts$/i.test(path)
        ? "typescript"
        : /\.[cm]?jsx$/i.test(path)
          ? "javascriptreact"
          : "javascript",
  find: async () => {
    try {
      const manifest = require.resolve("tsrs/package.json");
      const { version } = JSON.parse(await readFile(manifest, "utf8")) as { version: string };
      // The native binary is in a package for each platform; tsrs knows which.
      const { default: exePath } = (await import(pathToFileURL(join(dirname(manifest), "lib/getExePath.js")).href)) as {
        default: () => string;
      };
      return { command: exePath(), args: ["--lsp", "--stdio"], server: `tsrs ${version.replace(/-.*$/, "")}` };
    } catch {
      return null;
    }
  },
  prepare: linkWorkspacePackages,
  settings: {
    typescript: {
      inlayHints: {
        variableTypes: { enabled: true, suppressWhenTypeMatchesName: true },
        parameterTypes: { enabled: true },
        functionLikeReturnTypes: { enabled: true },
        propertyDeclarationTypes: { enabled: true },
      },
    },
  },
};

/** Every language with a plugin, in the order they're asked. */
export const LANGUAGE_PLUGINS: LanguagePlugin[] = [typescript];
