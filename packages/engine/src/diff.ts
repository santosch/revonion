import { createHash } from "node:crypto";
import type { FileChange, Hunk, OmittedFile } from "@revonion/schema";
import type { Git } from "./git.ts";
import { roleFor } from "./classify.ts";

/** Files whose patch is longer than this go to `omitted` instead of the bundle. */
export const MAX_PATCH_LINES = 4000;

/** File contents are included for highlighting in context, within these limits. */
export const MAX_CONTENT_BYTES = 256 * 1024;
export const MAX_TOTAL_CONTENT_BYTES = 8 * 1024 * 1024;

const DIFF_OPTIONS = ["--find-renames", "--no-color", "--no-ext-diff", "--no-textconv"];

export interface DiffResult {
  files: FileChange[];
  omitted: OmittedFile[];
  /** The files the repository's `.gitattributes` call generated (true) or not generated (false). */
  generated: Map<string, boolean>;
}

/**
 * What the `.gitattributes` at `source` say about each path's `linguist-generated` (the attribute
 * GitHub folds generated files by): true or false where they say it, nothing where they don't.
 * Read at a commit the PR doesn't control (its base), so a PR can't call its own code generated.
 * Git before 2.40 can't read attributes from a commit: then nothing.
 */
export async function generatedByAttributes(git: Git, source: string, paths: string[]): Promise<Map<string, boolean>> {
  const generated = new Map<string, boolean>();
  for (let i = 0; i < paths.length; i += 500) {
    const output = await git
      .run(["check-attr", "-z", `--source=${source}`, "linguist-generated", "--", ...paths.slice(i, i + 500)])
      .catch(() => "");
    const fields = output.split("\0");
    for (let j = 0; j + 2 < fields.length; j += 3) {
      const [path, , value] = [fields[j]!, fields[j + 1], fields[j + 2]];
      if (value === "set" || value === "true") generated.set(path, true);
      if (value === "unset" || value === "false") generated.set(path, false);
    }
  }
  return generated;
}

interface NameStatus {
  status: FileChange["status"] | "type-changed";
  similarity?: number;
  path: string;
  previousPath?: string;
}

const STATUS: Record<string, NameStatus["status"]> = {
  A: "added",
  M: "modified",
  D: "deleted",
  R: "renamed",
  C: "copied",
  T: "type-changed",
};

/** `git diff -z --name-status`: exact paths, also with spaces or newlines in them. */
export function parseNameStatus(output: string): NameStatus[] {
  const parts = output.split("\0");
  const entries: NameStatus[] = [];
  for (let i = 0; i < parts.length - 1;) {
    const code = parts[i++]!;
    const status = STATUS[code[0]!];
    if (!status) throw new Error(`Unknown git status "${code}"`);
    if (status === "renamed" || status === "copied") {
      const previousPath = parts[i++]!;
      const path = parts[i++]!;
      entries.push({ status, similarity: Number(code.slice(1)), previousPath, path });
    } else {
      entries.push({ status, path: parts[i++]! });
    }
  }
  return entries;
}

interface NumStat {
  path: string;
  additions: number;
  deletions: number;
  binary: boolean;
}

/** `git diff -z --numstat`: line counts, "-" for binary files. Renames list both paths. */
export function parseNumStat(output: string): NumStat[] {
  const parts = output.split("\0");
  const entries: NumStat[] = [];
  for (let i = 0; i < parts.length - 1;) {
    const [added, deleted, inlinePath] = parts[i++]!.split("\t");
    let path = inlinePath ?? "";
    if (path === "") {
      i++; // rename/copy: the old path, then the new one
      path = parts[i++]!;
    }
    const binary = added === "-";
    entries.push({ path, additions: binary ? 0 : Number(added), deletions: binary ? 0 : Number(deleted), binary });
  }
  return entries;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Splits a full patch into one chunk per file, in git's order. */
export function splitPatch(patch: string): string[] {
  const chunks: string[][] = [];
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) chunks.push([]);
    chunks.at(-1)?.push(line);
  }
  return chunks.map((lines) => lines.join("\n"));
}

function hunkId(path: string, header: string, body: string): string {
  return `h-${createHash("sha1").update(`${path}\0${header}\0${body}`).digest("hex").slice(0, 12)}`;
}

/** The hunks of one file's chunk of a patch. */
export function parseHunks(path: string, chunk: string): Omit<Hunk, "role">[] {
  const hunks: Omit<Hunk, "role">[] = [];
  let header: RegExpExecArray | null = null;
  let body: string[] = [];
  const flush = () => {
    if (!header) return;
    // A trailing empty line is the patch's final newline, not a context line.
    while (body.length > 0 && body.at(-1) === "") body.pop();
    const patch = body.join("\n");
    hunks.push({
      id: hunkId(path, header[0], patch),
      oldStart: Number(header[1]),
      oldLines: header[2] === undefined ? 1 : Number(header[2]),
      newStart: Number(header[3]),
      newLines: header[4] === undefined ? 1 : Number(header[4]),
      patch,
    });
  };
  for (const line of chunk.split("\n")) {
    const match = HUNK_HEADER.exec(line);
    if (match) {
      flush();
      header = match;
      body = [];
    } else if (header) {
      body.push(line);
    }
  }
  flush();
  return hunks;
}

/**
 * The changes between two commits, as GitHub shows them for a PR when `base` is the merge base.
 * Paths come from `--name-status -z`, counts from `--numstat -z`, hunks from the patch; all three
 * list files in the same order. Which files are generated says the `.gitattributes` at
 * `attributesFrom` (default: `base`).
 */
export async function collectDiff(
  git: Git,
  base: string,
  head: string,
  attributesFrom: string = base
): Promise<DiffResult> {
  const [nameStatus, numStat, patch] = await Promise.all([
    git.run(["diff", "-z", "--name-status", ...DIFF_OPTIONS, base, head]),
    git.run(["diff", "-z", "--numstat", ...DIFF_OPTIONS, base, head]),
    git.run(["diff", "--unified=3", "--src-prefix=a/", "--dst-prefix=b/", ...DIFF_OPTIONS, base, head]),
  ]);
  const names = parseNameStatus(nameStatus);
  const stats = parseNumStat(numStat);
  const chunks = splitPatch(patch);
  if (names.length !== stats.length || names.length !== chunks.length) {
    throw new Error(
      `git diff outputs disagree: ${names.length} names, ${stats.length} stats, ${chunks.length} patches`
    );
  }

  const generated = await generatedByAttributes(
    git,
    attributesFrom,
    names.map((name) => name.path)
  );
  const files: FileChange[] = [];
  const omitted: OmittedFile[] = [];
  names.forEach((name, i) => {
    const stat = stats[i]!;
    if (stat.path !== name.path)
      throw new Error(`git diff outputs disagree on file ${i}: ${name.path} vs ${stat.path}`);
    const status = name.status === "type-changed" ? "modified" : name.status;
    const role = roleFor(name.path, generated.get(name.path));
    let hunks = parseHunks(name.path, chunks[i]!).map((h) => ({ ...h, role }));
    const patchLines = hunks.reduce((sum, h) => sum + h.patch.split("\n").length, 0);
    if (stat.binary) {
      omitted.push({ path: name.path, reason: "binary" });
    } else if (patchLines > MAX_PATCH_LINES) {
      omitted.push({ path: name.path, reason: "too-large", detail: `${patchLines} changed lines` });
      hunks = [];
    }
    files.push({
      path: name.path,
      ...(name.previousPath ? { previousPath: name.previousPath } : {}),
      status,
      binary: stat.binary,
      additions: stat.additions,
      deletions: stat.deletions,
      hunks,
    });
  });
  await attachContents(git, base, head, files);
  return { files, omitted, generated };
}

/**
 * Adds both versions of each shown file, so the UI can highlight hunks in context (a hunk may start
 * inside a comment). Large files, and anything past the total budget, go without: the UI then
 * highlights the hunk alone.
 */
async function attachContents(git: Git, base: string, head: string, files: FileChange[]): Promise<void> {
  let budget = MAX_TOTAL_CONTENT_BYTES;
  const take = (content: string | null) => {
    if (content === null) return undefined;
    const bytes = Buffer.byteLength(content);
    if (bytes > MAX_CONTENT_BYTES || bytes > budget) return undefined;
    budget -= bytes;
    return content;
  };
  for (const file of files) {
    if (file.binary || file.hunks.length === 0) continue;
    const baseContent =
      file.status === "added" ? undefined : take(await git.show(base, file.previousPath ?? file.path));
    const headContent = file.status === "deleted" ? undefined : take(await git.show(head, file.path));
    if (baseContent !== undefined) file.baseContent = baseContent;
    if (headContent !== undefined) file.headContent = headContent;
  }
}

/**
 * Modified files in which only the amount of whitespace changed. `-b` rather than `-w`: removing
 * or adding whitespace between characters (`"a b"` → `"ab"`) is a real change.
 */
export async function whitespaceOnlyFiles(
  git: Git,
  base: string,
  head: string,
  files: FileChange[]
): Promise<Set<string>> {
  const output = await git.run([
    "diff",
    "-z",
    "--numstat",
    "--ignore-space-change",
    "--ignore-blank-lines",
    ...DIFF_OPTIONS,
    base,
    head,
  ]);
  const ignoringWhitespace = new Map(parseNumStat(output).map((stat) => [stat.path, stat]));
  const result = new Set<string>();
  for (const file of files) {
    if (file.status !== "modified" || file.binary || file.additions + file.deletions === 0) continue;
    const stat = ignoringWhitespace.get(file.path);
    // Git leaves files out, or counts 0/0, when nothing but whitespace changed.
    if (!stat || (stat.additions === 0 && stat.deletions === 0)) result.add(file.path);
  }
  return result;
}
