import type { Hunk } from "./bundle.ts";

/** A line of a hunk: added, removed or unchanged, with its numbers in the old and the new file. */
export interface HunkLine {
  kind: "add" | "del" | "ctx";
  oldNo?: number;
  newNo?: number;
  text: string;
}

/** A hunk's unified-diff body as numbered lines ("\ No newline at end of file" left out). */
export function hunkLines(hunk: Pick<Hunk, "oldStart" | "newStart" | "patch">): HunkLine[] {
  const lines: HunkLine[] = [];
  let oldNo = hunk.oldStart;
  let newNo = hunk.newStart;
  for (const raw of hunk.patch.split("\n")) {
    if (raw.startsWith("\\")) continue;
    const sign = raw[0];
    const text = raw.slice(1);
    if (sign === "+") lines.push({ kind: "add", newNo: newNo++, text });
    else if (sign === "-") lines.push({ kind: "del", oldNo: oldNo++, text });
    else lines.push({ kind: "ctx", oldNo: oldNo++, newNo: newNo++, text: sign === " " ? text : raw });
  }
  return lines;
}
