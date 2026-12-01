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

/** The items with each run of lines between rows changed by `change`; rows stay as they are. */
export function mapLineRuns(items: DiffItem[], change: (lines: CodeLine[]) => CodeLine[]): DiffItem[] {
  const out: DiffItem[] = [];
  let run: CodeLine[] = [];
  const flush = () => {
    if (run.length > 0) out.push(...asItems(change(run)));
    run = [];
  };
  for (const item of items) {
    if (item.kind === "line") run.push(item.line);
    else {
      flush();
      out.push(item);
    }
  }
  flush();
  return out;
}
