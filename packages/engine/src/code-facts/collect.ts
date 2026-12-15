import { readFile, readlink, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { USAGE_PLACES, type CodeFacts, type FileChange, type Usage } from "@revonion/schema";
import { Git } from "../git.ts";
import { startLanguageServer, type LanguageServer } from "./lsp.ts";
import { LANGUAGE_PLUGINS, type LanguagePlugin } from "./plugins.ts";
import { identifiersOf, shownLines } from "./scan.ts";

// What language servers know about the code a review shows: types and documentation on hover,
// declarations, inferred types, exact references for the usage counts. A review is whole without
// it: whatever fails (no server for a language, one that breaks or takes too long) leaves that part
// out, and the usage counts stay the name search's.

export interface CodeFactsOptions {
  /** The checkout, at the PR's head. */
  root: string;
  files: FileChange[];
  /** Files whose content on disk isn't the PR's (uncommitted changes): neither asked about nor read. */
  skip?: ReadonlySet<string>;
  /** Stops it; what's found by then is kept, and the checkout is left as it was. */
  signal?: AbortSignal;
  /** The name search's usages, made exact where a server finds every file the search found. */
  usages: Usage[];
  plugins?: LanguagePlugin[];
  progress?: (message: string) => void;
  /** How long it may take in all; what's found by then is kept. */
  budgetMs?: number;
  /** Names asked about at most, per review. */
  maxNames?: number;
}

export interface CodeFactsResult {
  facts: CodeFacts | undefined;
  usages: Usage[];
  /** What didn't work, for the generation's warnings. */
  notes: string[];
}

/** Hunk roles whose names are worth asking about. */
const ROLES = new Set(["code", "test", "config"]);
/** Requests in flight at once. */
const IN_FLIGHT = 64;
/** A hover longer than this is cut. */
const MAX_HOVER = 4000;
/** An inline type longer than this is cut, like an editor's. */
const MAX_INLAY = 60;
/** Content of files outside the PR that declarations are in, at most per file and in all. */
const MAX_SOURCE = 300_000;
const MAX_SOURCES = 4_000_000;

export async function collectCodeFacts(options: CodeFactsOptions): Promise<CodeFactsResult> {
  const { root, files, plugins = LANGUAGE_PLUGINS, progress = () => {}, skip = new Set<string>() } = options;
  const deadline = Date.now() + (options.budgetMs ?? 120_000);
  const late = () => Date.now() > deadline;
  const stopped = () => late() || options.signal?.aborted === true;
  let namesLeft = options.maxNames ?? 30_000;
  const notes: string[] = [];
  const servers: string[] = [];
  const hovers = new Table();
  const definitions = new Table();
  const definitionList: CodeFacts["definitions"] = [];
  const factFiles: CodeFacts["files"] = [];
  let usages = options.usages;

  const coveredBy = (plugin: LanguagePlugin) =>
    files.filter(
      (f) =>
        f.status !== "deleted" && !skip.has(f.path) && plugin.covers(f.path) && f.hunks.some((h) => ROLES.has(h.role))
    );
  if (!plugins.some((plugin) => coveredBy(plugin).length > 0)) return { facts: undefined, usages, notes };
  // A server follows links, and so would the files read here: one out of the repository could
  // bring other files of this machine into the bundle, or a device that never ends.
  const outward = await linkOutOf(root);
  if (outward !== null) {
    notes.push(
      `${outward} links out of the repository, so no language server reads the checkout; the review shows the code without types and declarations.`
    );
    return { facts: undefined, usages, notes };
  }

  for (const plugin of plugins) {
    const covered = coveredBy(plugin);
    if (covered.length === 0 || stopped()) continue;
    const found = await plugin.find().catch(() => null);
    if (!found) {
      notes.push(
        `No language server for ${plugin.language} was found; the review shows its code without types and declarations.`
      );
      continue;
    }
    progress(`Reading types and declarations (${plugin.language}, ${found.server})…`);
    let server: LanguageServer | undefined;
    let undo = async () => {};
    try {
      if (plugin.prepare) undo = await plugin.prepare(root);
      server = await startLanguageServer(found.command, found.args, { cwd: root, settings: plugin.settings });
      await server.request("initialize", {
        processId: process.pid,
        rootUri: pathToFileURL(root).href,
        workspaceFolders: [{ uri: pathToFileURL(root).href, name: "checkout" }],
        capabilities: {
          textDocument: {
            hover: { contentFormat: ["markdown", "plaintext"] },
            definition: { linkSupport: false },
            references: {},
            inlayHint: {},
          },
          workspace: { configuration: true },
        },
      });
      server.notify("initialized", {});
      if (plugin.settings) server.notify("workspace/didChangeConfiguration", { settings: plugin.settings });

      const texts = new Map<string, string[]>();
      for (const file of covered) {
        if (stopped() || namesLeft <= 0) break;
        const text = await readFile(join(root, file.path), "utf8").catch(() => null);
        if (text === null) continue;
        const lines = text.split("\n");
        texts.set(file.path, lines);
        const uri = pathToFileURL(join(root, file.path)).href;
        server.notify("textDocument/didOpen", {
          textDocument: { uri, languageId: plugin.languageId(file.path), version: 1, text },
        });

        // The names on the lines the diff shows.
        const spots: { line: number; column: number; length: number }[] = [];
        let previous = -1;
        let inComment = false;
        for (const no of shownLines(file)) {
          if (no !== previous + 1) inComment = false;
          const scanned = identifiersOf(lines[no - 1] ?? "", inComment);
          inComment = scanned.inComment;
          previous = no;
          for (const spot of scanned.spots) spots.push({ line: no, ...spot });
        }
        const asked = spots.slice(0, Math.max(0, namesLeft));
        namesLeft -= asked.length;

        const names: CodeFacts["files"][number]["names"] = [];
        await eachLimited(asked, IN_FLIGHT, stopped, async ({ line, column, length }) => {
          const position = { line: line - 1, character: column };
          const [hover, definition] = await Promise.all([
            server!.request("textDocument/hover", { textDocument: { uri }, position }).catch(() => null),
            server!.request("textDocument/definition", { textDocument: { uri }, position }).catch(() => null),
          ]);
          const shown = hoverText(hover);
          const target = definitionOf(definition, root);
          const self = target && target.path === file.path && target.line === line && target.column === column;
          const hoverAt = shown === null ? -1 : hovers.index(shown);
          let definitionAt = -1;
          if (target && !self) {
            const key = `${target.path}:${target.line}:${target.column}`;
            definitionAt = definitions.index(key);
            if (definitionAt === definitionList.length) definitionList.push(target);
          }
          if (hoverAt >= 0 || definitionAt >= 0) names.push([line, column, length, hoverAt, definitionAt]);
        });

        // Inferred types, on the lines the diff shows.
        const shown = new Set(shownLines(file));
        const inlays: CodeFacts["files"][number]["inlays"] = [];
        if (!stopped() && shown.size > 0) {
          const first = Math.min(...shown);
          const last = Math.max(...shown);
          const hints = await server
            .request<unknown[]>("textDocument/inlayHint", {
              textDocument: { uri },
              range: { start: { line: first - 1, character: 0 }, end: { line: last, character: 0 } },
            })
            .catch(() => null);
          for (const hint of Array.isArray(hints) ? hints : []) {
            const inlay = inlayOf(hint, lines);
            if (inlay && shown.has(inlay[0])) inlays.push(inlay);
          }
        }
        if (names.length > 0 || inlays.length > 0) {
          const byPlace = (a: [number, number, ...unknown[]], b: [number, number, ...unknown[]]) =>
            a[0] - b[0] || a[1] - b[1];
          factFiles.push({ path: file.path, names: names.toSorted(byPlace), inlays: inlays.toSorted(byPlace) });
        }
      }

      // The usage counts: exact where the server finds every file the name search found.
      const exact = [...usages];
      await eachLimited(
        exact.map((usage, index) => ({ usage, index })),
        8,
        stopped,
        async ({ usage, index }) => {
          const lines = texts.get(usage.path);
          if (!lines || !plugin.covers(usage.path)) return;
          const column = nameColumn(lines[usage.line - 1] ?? "", usage.name);
          if (column < 0) return;
          const references = await server!
            .request("textDocument/references", {
              textDocument: { uri: pathToFileURL(join(root, usage.path)).href },
              position: { line: usage.line - 1, character: column },
              context: { includeDeclaration: false },
            })
            .catch(() => null);
          if (Array.isArray(references)) exact[index] = exactUsage(usage, references, root);
        }
      );
      usages = exact;
      servers.push(found.server);
    } catch (error) {
      notes.push(
        `${plugin.language}'s types and declarations couldn't be read (${(error as Error).message}); the review shows the code without them.`
      );
    } finally {
      await server?.close().catch(() => {});
      await undo().catch(() => {});
    }
  }
  if (late()) notes.push("Reading types and declarations took too long; the review has those found until then.");

  if (factFiles.length === 0) return { facts: undefined, usages, notes };
  return {
    facts: {
      servers,
      hovers: hovers.values,
      definitions: definitionList,
      sources: await sourcesFor(definitionList, files, root, skip),
      files: factFiles,
    },
    usages,
    notes,
  };
}

/** Strings, each once, by their index in the order they came. */
class Table {
  readonly values: string[] = [];
  private readonly indexes = new Map<string, number>();
  index(value: string): number {
    let index = this.indexes.get(value);
    if (index === undefined) {
      index = this.values.length;
      this.values.push(value);
      this.indexes.set(value, index);
    }
    return index;
  }
}

/** Runs `work` on each item, at most `limit` at once, and starts none once `stop` says so. */
async function eachLimited<T>(items: T[], limit: number, stop: () => boolean, work: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !stop()) await work(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * A hover as Markdown, or null when there's nothing worth showing: no hover, or a type the server
 * couldn't tell (`any`, as in code whose packages aren't installed), which would mislead.
 */
export function hoverText(hover: unknown): string | null {
  const contents = (hover as { contents?: unknown } | null)?.contents;
  const parts = (Array.isArray(contents) ? contents : [contents]).flatMap((part): string[] => {
    if (typeof part === "string") return part ? [part] : [];
    if (part && typeof part === "object") {
      const { value, language } = part as { value?: unknown; language?: unknown };
      if (typeof value !== "string" || !value) return [];
      return [typeof language === "string" ? `\`\`\`${language}\n${value}\n\`\`\`` : value];
    }
    return [];
  });
  const text = parts.join("\n\n").trim();
  if (!text) return null;
  const code = /```[\w-]*\n([\s\S]*?)```/.exec(text)?.[1] ?? "";
  if (/\bany\b/.test(code)) return null;
  return text.length > MAX_HOVER ? `${text.slice(0, MAX_HOVER)}…` : text;
}

/** Where a definition answer points, if that's in the repository (not a package, not the compiler's libraries). */
export function definitionOf(answer: unknown, root: string): CodeFacts["definitions"][number] | null {
  const first = (Array.isArray(answer) ? answer[0] : answer) as
    | { uri?: string; targetUri?: string; range?: Range; targetSelectionRange?: Range }
    | null
    | undefined;
  const uri = first?.uri ?? first?.targetUri;
  const range = first?.range ?? first?.targetSelectionRange;
  if (!uri || !range) return null;
  const path = repositoryPath(uri, root);
  return path ? { path, line: range.start.line + 1, column: range.start.character } : null;
}

interface Range {
  start: { line: number; character: number };
}

/** A file URI as a path in the repository, or null when it is outside it or in installed packages. */
function repositoryPath(uri: string, root: string): string | null {
  let file: string;
  try {
    file = fileURLToPath(uri);
  } catch {
    return null;
  }
  const path = relative(root, file);
  if (!path || path.startsWith("..") || isAbsolute(path) || path.split(sep).includes("node_modules")) return null;
  return path.split(sep).join("/");
}

/**
 * An inlay hint as a type to show inline, or null: another kind, a type the server couldn't tell, or
 * the type of a function written right after it (its own signature says it already).
 */
export function inlayOf(hint: unknown, lines: string[] = []): CodeFacts["files"][number]["inlays"][number] | null {
  const { position, label, kind } = (hint ?? {}) as {
    position?: { line: number; character: number };
    label?: string | { value: string }[];
    kind?: number;
  };
  // Kind 2 is a parameter's name at a call; only types (1, or none given) are wanted.
  if (!position || kind === 2) return null;
  const text = typeof label === "string" ? label : Array.isArray(label) ? label.map((part) => part.value).join("") : "";
  if (!text.trim() || /\bany\b/.test(text)) return null;
  const after = lines[position.line]?.slice(position.character) ?? "";
  const isFunction = /^:\s*(<|\()/.test(text) && /=>/.test(text);
  if (isFunction && /^\s*=\s*(async\b\s*)?(function\b|\(|<|[\w$]+\s*=>)/.test(after)) return null;
  return [position.line + 1, position.character, text.length > MAX_INLAY ? `${text.slice(0, MAX_INLAY - 1)}…` : text];
}

/** Where `name` stands on a line as a whole word, or -1. */
function nameColumn(line: string, name: string): number {
  const match = new RegExp(`(?<![\\w$])${name.replace(/[$]/g, "\\$")}(?![\\w$])`).exec(line);
  return match ? match.index : -1;
}

/**
 * A usage with the server's references as its places, if they cover every file the name search
 * found it in: the search then found nothing the server missed, only mentions in comments and
 * other things of the same name. Otherwise (a file of another project, say) the search's stays.
 */
export function exactUsage(usage: Usage, references: unknown[], root: string): Usage {
  const places = new Map<string, { path: string; line: number }>();
  for (const reference of references) {
    const { uri, range } = (reference ?? {}) as { uri?: string; range?: Range };
    if (!uri || !range) continue;
    const path = repositoryPath(uri, root);
    const line = range.start.line + 1;
    if (!path || (path === usage.path && line === usage.line)) continue;
    places.set(`${path}:${line}`, { path, line });
  }
  // The declaration's own file the server has open: it misses nothing there, so it counts on neither side.
  const files = new Set([...places.values()].map((p) => p.path));
  const otherFiles = [...files].filter((path) => path !== usage.path).length;
  const searched = new Set(usage.places.map((p) => p.path).filter((path) => path !== usage.path));
  const searchedFiles = usage.files - (usage.places.some((p) => p.path === usage.path) ? 1 : 0);
  if (otherFiles < searchedFiles || [...searched].some((path) => !files.has(path))) return usage;
  const sorted = [...places.values()].toSorted((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  return { ...usage, count: sorted.length, files: files.size, places: sorted.slice(0, USAGE_PLACES), exact: true };
}

/**
 * The content of files declarations are in that the bundle has none of, within limits: regular
 * files in the repository only, none with uncommitted changes.
 */
async function sourcesFor(
  definitions: CodeFacts["definitions"],
  files: FileChange[],
  root: string,
  skip: ReadonlySet<string>
): Promise<CodeFacts["sources"]> {
  const withContent = new Set(files.filter((f) => f.headContent !== undefined).map((f) => f.path));
  const inside = await realpath(root);
  const sources: CodeFacts["sources"] = [];
  let total = 0;
  for (const path of [...new Set(definitions.map((d) => d.path))].toSorted()) {
    if (withContent.has(path) || skip.has(path)) continue;
    const full = await realpath(join(root, path)).catch(() => null);
    if (full === null || !within(inside, full)) continue;
    const size = await stat(full).then(
      (s) => (s.isFile() ? s.size : Infinity),
      () => Infinity
    );
    if (size > MAX_SOURCE || total + size > MAX_SOURCES) continue;
    const content = await readFile(full, "utf8").catch(() => null);
    if (content === null) continue;
    total += size;
    sources.push({ path, content });
  }
  return sources;
}

/** Whether `path` is `folder` or in it; both absolute. */
function within(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/** The first symbolic link the checkout's git tracks that leads out of it, or null. */
async function linkOutOf(root: string): Promise<string | null> {
  const listed = await new Git(root).run(["ls-files", "-s", "-z"]);
  const inside = await realpath(root);
  for (const entry of listed.split("\0")) {
    if (!entry.startsWith("120000 ")) continue;
    const path = entry.slice(entry.indexOf("\t") + 1);
    const link = join(inside, path);
    // Where it leads in the end; for a link to nothing (yet), where it points.
    const target = await realpath(link).catch(async () => {
      const folder = await realpath(dirname(link)).catch(() => dirname(link));
      return resolve(folder, await readlink(link).catch(() => "."));
    });
    if (!within(inside, target)) return path;
  }
  return null;
}
