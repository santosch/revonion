import type { Anchor, CodeSnippet, FileChange } from "@onion-review/schema";
import type { Git } from "../git.ts";

// The model points at code; the engine checks that the code is there and copies it itself. A
// pointer to lines that don't exist is dropped, so nothing in a review is made up.

/** A range of lines as the model gives it. */
export interface RawAnchor {
  path: string;
  side: "old" | "new";
  startLine: number;
  endLine: number;
}

/** The longest stretch of code a snippet carries. */
export const MAX_SNIPPET_LINES = 40;

/** Paths inside the repository only: relative, no way up, not git's own files. */
export function isRepoPath(path: string): boolean {
  if (path === "" || path.startsWith("/") || /^[A-Za-z]:/.test(path)) return false;
  const parts = path.split("/");
  return !parts.includes("..") && parts[0] !== ".git";
}

/** File contents on both sides of a PR, read once each: from the bundle's files, else from git. */
export class SourceFiles {
  readonly #cache = new Map<string, Promise<string[] | null>>();
  readonly #git: Git;
  readonly #base: string;
  readonly #head: string;
  readonly #files: Map<string, FileChange>;

  constructor(git: Git, base: string, head: string, files: FileChange[]) {
    this.#git = git;
    this.#base = base;
    this.#head = head;
    this.#files = new Map(files.map((f) => [f.path, f]));
  }

  file(path: string): FileChange | undefined {
    return this.#files.get(path);
  }

  /** The lines of a file on one side, or null if it doesn't exist there. */
  lines(path: string, side: "old" | "new"): Promise<string[] | null> {
    const key = `${side}:${path}`;
    let lines = this.#cache.get(key);
    if (!lines) {
      lines = this.#read(path, side);
      this.#cache.set(key, lines);
    }
    return lines;
  }

  async #read(path: string, side: "old" | "new"): Promise<string[] | null> {
    if (!isRepoPath(path)) return null;
    const file = this.#files.get(path);
    if (file?.binary) return null;
    if (side === "new" && file?.status === "deleted") return null;
    if (side === "old" && file?.status === "added") return null;
    const known = side === "new" ? file?.headContent : file?.baseContent;
    // A moved file's old side lives at its old path.
    const content = known ?? (await this.#readFile(side, side === "old" ? (file?.previousPath ?? path) : path));
    if (content === null || content.includes("\0")) return null; // missing, or binary
    const lines = content.split("\n").map((line) => line.replace(/\r$/, ""));
    if (content.endsWith("\n")) lines.pop();
    return lines;
  }

  /** A file at one side's commit; null for anything that isn't a file there (a directory, nothing). */
  async #readFile(side: "old" | "new", path: string): Promise<string | null> {
    const ref = side === "new" ? this.#head : this.#base;
    const type = await this.#git.run(["cat-file", "-t", `${ref}:${path}`]).catch(() => "");
    return type.trim() === "blob" ? this.#git.show(ref, path) : null;
  }
}

/** A range clamped to the file, or null when it doesn't fit at all. */
async function checked(raw: RawAnchor, sources: SourceFiles) {
  const start = Math.min(raw.startLine, raw.endLine);
  const end = Math.max(raw.startLine, raw.endLine);
  if (!Number.isInteger(start) || start < 1) return null;
  const lines = await sources.lines(raw.path, raw.side);
  if (!lines || start > lines.length) return null;
  return { lines, start, end: Math.min(end, lines.length) };
}

/**
 * A checked anchor: inside one hunk of the diff it points there; elsewhere it carries the code as
 * a snippet (at most MAX_SNIPPET_LINES lines).
 */
export async function resolveAnchor(raw: RawAnchor, sources: SourceFiles): Promise<Anchor | null> {
  const range = await checked(raw, sources);
  if (!range) return null;
  const { lines, start, end } = range;
  const hunk = sources.file(raw.path)?.hunks.find((h) => {
    const [first, count] = raw.side === "new" ? [h.newStart, h.newLines] : [h.oldStart, h.oldLines];
    return count > 0 && start >= first && end <= first + count - 1;
  });
  if (hunk) return { path: raw.path, side: raw.side, startLine: start, endLine: end, hunkId: hunk.id };
  const last = Math.min(end, start + MAX_SNIPPET_LINES - 1);
  return {
    path: raw.path,
    side: raw.side,
    startLine: start,
    endLine: last,
    snippet: snippet(raw, sources, lines, start, last),
  };
}

/** The code of a range as a snippet, e.g. how the repository usually does something. */
export async function resolveSnippet(raw: RawAnchor, sources: SourceFiles): Promise<CodeSnippet | null> {
  const range = await checked(raw, sources);
  if (!range) return null;
  return snippet(raw, sources, range.lines, range.start, Math.min(range.end, range.start + MAX_SNIPPET_LINES - 1));
}

function snippet(raw: RawAnchor, sources: SourceFiles, lines: string[], start: number, end: number): CodeSnippet {
  const language = sources.file(raw.path)?.language;
  return {
    path: raw.path,
    startLine: start,
    code: lines.slice(start - 1, end).join("\n"),
    ref: raw.side === "old" ? "base" : "head",
    ...(language ? { language } : {}),
  };
}
