import type { ReactNode } from "react";
import type { CodeLine } from "../model/diff";

/** A line of code, or a full-width row between lines (a gap to expand, a note). */
export type DiffItem =
  | { kind: "line"; line: CodeLine }
  /** "gap" rows stand for hidden lines and are tinted; "note" rows are plain. */
  | { kind: "row"; key: string; content: ReactNode; tone?: "gap" | "note" };

export const asItems = (lines: CodeLine[]): DiffItem[] => lines.map((line) => ({ kind: "line", line }));
