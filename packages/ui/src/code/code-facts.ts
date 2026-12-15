import type { CodeFacts, ReviewBundle } from "@revonion/schema";
import { useMemo } from "react";
import { useMaybeReview } from "../state/context";

// What language servers knew about a file's code (see `CodeFacts` in the schema), by line: names
// with their hover and declaration, and inferred types.

export type Definition = CodeFacts["definitions"][number];

export interface NameFact {
  column: number;
  length: number;
  /** What the name is, as Markdown; null when the server couldn't tell. */
  hover: string | null;
  definition: Definition | null;
}

export interface InlayFact {
  column: number;
  text: string;
}

export interface FileFacts {
  names: Map<number, NameFact[]>;
  inlays: Map<number, InlayFact[]>;
}

const byFacts = new WeakMap<CodeFacts, Map<string, FileFacts>>();

/** A file's facts by line, worked out once per bundle. */
export function fileFacts(facts: CodeFacts | undefined, path: string | undefined): FileFacts | null {
  if (!facts || !path) return null;
  let files = byFacts.get(facts);
  if (!files) {
    files = new Map();
    for (const file of facts.files) {
      const names = new Map<number, NameFact[]>();
      for (const [line, column, length, hover, definition] of file.names) {
        const fact = {
          column,
          length,
          hover: facts.hovers[hover] ?? null,
          definition: facts.definitions[definition] ?? null,
        };
        names.set(line, [...(names.get(line) ?? []), fact]);
      }
      const inlays = new Map<number, InlayFact[]>();
      for (const [line, column, text] of file.inlays) inlays.set(line, [...(inlays.get(line) ?? []), { column, text }]);
      files.set(file.path, { names, inlays });
    }
    byFacts.set(facts, files);
  }
  return files.get(path) ?? null;
}

export function useFileFacts(path: string | undefined): FileFacts | null {
  const facts = useMaybeReview((s) => s.model.bundle.codeFacts);
  return useMemo(() => fileFacts(facts, path), [facts, path]);
}

/**
 * A file's content to show a declaration in: the PR's file, or one the bundle carries for its
 * declarations; null when neither has it.
 */
export function definitionFile(
  bundle: ReviewBundle,
  path: string
): { kind: "pr"; file: ReviewBundle["files"][number] } | { kind: "source"; content: string } | null {
  const file = bundle.files.find((f) => f.path === path && f.headContent !== undefined);
  if (file) return { kind: "pr", file };
  const source = bundle.codeFacts?.sources.find((s) => s.path === path);
  return source ? { kind: "source", content: source.content } : null;
}

/** The name a fact is about must stand where it says on the line: facts of other text are left out. */
export const factFits = (text: string, fact: { column: number; length: number }) =>
  /^[\p{ID_Start}_$][\p{ID_Continue}$\u200c\u200d]*$/u.test(text.slice(fact.column, fact.column + fact.length));
