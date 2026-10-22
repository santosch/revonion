import type { ReactNode } from "react";
import type { CodeLine } from "../model/diff";

/**
 * A line of code, or a full-width row between lines: hidden lines (clickable to reveal them) or
 * changes shown elsewhere. A row's icon sits in the line-number column.
 */
export type DiffItem =
  | { kind: "line"; line: CodeLine }
  | { kind: "row"; key: string; content: ReactNode; icon?: ReactNode; onClick?: () => void };

export const asItems = (lines: CodeLine[]): DiffItem[] => lines.map((line) => ({ kind: "line", line }));
