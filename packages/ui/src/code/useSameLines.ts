import { useState } from "react";
import { sameLines, type CodeLine } from "../model/diff";

/**
 * The lines as they were while they show the same: a view that builds its lines anew (for a comment
 * added elsewhere in the file) keeps its highlighting, and its rows don't render again.
 */
export function useSameLines(lines: CodeLine[]): CodeLine[] {
  const [kept, setKept] = useState(lines);
  if (kept === lines || sameLines(kept, lines)) return kept;
  setKept(lines);
  return lines;
}
