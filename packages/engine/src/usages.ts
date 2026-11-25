import { USAGE_PLACES, type FileChange, type Usage } from "@revonion/schema";
import type { Git } from "./git.ts";

// Where what a PR declares is used: functions, classes and exported constants it adds, and the
// lines across the repository (at the PR's head) that name them. By name, like a search: a
// mention in a comment counts too, and a name declared twice counts the other's uses.

type Kind = Usage["kind"];

/** Declarations a line can start, per language, with the name as the first group. */
const DECLARATIONS: { files: RegExp; patterns: [RegExp, Kind][] }[] = [
  {
    files: /\.([cm]?[jt]sx?|vue|svelte)$/i,
    patterns: [
      [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/, "function"],
      [/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, "class"],
      // An arrow function at the top level, exported or not.
      [
        /^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/,
        "function",
      ],
      [/^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/, "constant"],
    ],
  },
  {
    files: /\.pyi?$/i,
    patterns: [
      [/^(?:async\s+)?def\s+([A-Za-z_]\w*)/, "function"],
      [/^class\s+([A-Za-z_]\w*)/, "class"],
    ],
  },
  { files: /\.go$/i, patterns: [[/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/, "function"]] },
  {
    files: /\.rs$/i,
    patterns: [[/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/, "function"]],
  },
];

/** Names too short to tell apart by a search. */
const MIN_NAME = 3;
/** Declarations looked up at most, the first ones of the PR. */
const MAX_NAMES = 300;

interface Declaration {
  name: string;
  kind: Kind;
  path: string;
  line: number;
}

function declared(path: string, text: string): Omit<Declaration, "path" | "line"> | null {
  const language = DECLARATIONS.find((d) => d.files.test(path));
  for (const [pattern, kind] of language?.patterns ?? []) {
    const name = pattern.exec(text)?.[1];
    if (name && name.length >= MIN_NAME) return { name, kind };
  }
  return null;
}

/**
 * What the PR declares anew: declarations on added lines of code (not tests, generated files…),
 * unless a removed line declared the same name (a changed signature, moved code).
 */
export function newDeclarations(files: FileChange[]): Declaration[] {
  const added: Declaration[] = [];
  const removed = new Set<string>();
  for (const file of files) {
    for (const hunk of file.hunks) {
      if (hunk.role !== "code") continue;
      let newNo = hunk.newStart;
      for (const raw of hunk.patch.split("\n")) {
        if (raw.startsWith("\\")) continue;
        const sign = raw[0];
        const text = raw.slice(1);
        if (sign === "-") {
          const found = declared(file.previousPath ?? file.path, text);
          if (found) removed.add(found.name);
          continue;
        }
        if (sign === "+") {
          const found = declared(file.path, text);
          if (found) added.push({ ...found, path: file.path, line: newNo });
        }
        newNo++;
      }
    }
  }
  return added.filter((d) => !removed.has(d.name)).slice(0, MAX_NAMES);
}

const escape = (name: string) => name.replace(/[$]/g, "\\$");

/** Where each declaration's name is found at the PR's head, its own line aside. */
export async function findUsages(repo: Git, headSha: string, files: FileChange[]): Promise<Usage[]> {
  const declarations = newDeclarations(files);
  if (declarations.length === 0) return [];
  const names = [...new Set(declarations.map((d) => d.name))];
  let output: string;
  try {
    output = await repo.run(["grep", "-n", "-I", "-F", "-w", ...names.flatMap((name) => ["-e", name]), headSha, "--"]);
  } catch {
    // Nothing found ends git grep with an error too.
    output = "";
  }
  const words = new Map(names.map((name) => [name, new RegExp(`(?<![\\w$])${escape(name)}(?![\\w$])`)]));
  const found = new Map<string, { path: string; line: number }[]>();
  const prefix = `${headSha}:`;
  for (const row of output.split("\n")) {
    if (!row.startsWith(prefix)) continue;
    const match = /^([^:]+):(\d+):(.*)$/.exec(row.slice(prefix.length));
    if (!match) continue;
    const [, path, line, text] = match;
    for (const [name, word] of words) {
      if (word.test(text!)) found.set(name, [...(found.get(name) ?? []), { path: path!, line: Number(line) }]);
    }
  }
  return declarations.map((d) => {
    const places = (found.get(d.name) ?? []).filter((p) => p.path !== d.path || p.line !== d.line);
    return {
      ...d,
      count: places.length,
      files: new Set(places.map((p) => p.path)).size,
      places: places.slice(0, USAGE_PLACES),
    };
  });
}
