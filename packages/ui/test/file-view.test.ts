import type { FileChange, Hunk } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { fileSegments, foldElsewhere, gapLines, lineCount, revealGap, wholeFileLines } from "../src/model/file-view";

// A 12-line file with two changes: line 3 replaced, and a line inserted after line 9.
const base = ["a1", "a2", "old3", "a4", "a5", "a6", "a7", "a8", "a9", "a10", "a11"].join("\n") + "\n";
const head = ["a1", "a2", "new3", "a4", "a5", "a6", "a7", "a8", "a9", "added", "a10", "a11"].join("\n") + "\n";

const hunk = (
  id: string,
  oldStart: number,
  oldLines: number,
  newStart: number,
  newLines: number,
  patch: string[]
): Hunk => ({
  id,
  oldStart,
  oldLines,
  newStart,
  newLines,
  patch: patch.join("\n"),
  role: "code",
});

const first = hunk("h1", 2, 3, 2, 3, [" a2", "-old3", "+new3", " a4"]);
const second = hunk("h2", 9, 2, 9, 3, [" a9", "+added", " a10"]);

const file: FileChange = {
  path: "f.ts",
  status: "modified",
  binary: false,
  additions: 2,
  deletions: 1,
  hunks: [second, first],
  baseContent: base,
  headContent: head,
};

describe("fileSegments", () => {
  it("finds the gaps before, between and after the hunks, with the offset to old line numbers", () => {
    expect(fileSegments(file)).toEqual([
      { kind: "gap", gap: { id: "start~h1", from: 1, to: 1, oldOffset: 0, position: "start" } },
      { kind: "hunk", hunk: first, shown: true },
      { kind: "gap", gap: { id: "h1~h2", from: 5, to: 8, oldOffset: 0, position: "between" } },
      { kind: "hunk", hunk: second, shown: true },
      { kind: "gap", gap: { id: "h2~end", from: 12, to: 12, oldOffset: -1, position: "end" } },
    ]);
  });

  it("keeps other groups' hunks in place, marked as not shown", () => {
    const segments = fileSegments(file, new Set(["h2"]));
    expect(segments.filter((s) => s.kind === "hunk").map((s) => [s.hunk.id, s.shown])).toEqual([
      ["h1", false],
      ["h2", true],
    ]);
  });

  it("doesn't know where the file ends without its content", () => {
    const { headContent: _, ...withoutContent } = file;
    expect(fileSegments(withoutContent).at(-1)).toEqual({
      kind: "gap",
      gap: { id: "h2~end", from: 12, to: null, oldOffset: -1, position: "end" },
    });
  });
});

describe("gap lines", () => {
  it("numbers revealed lines on both sides", () => {
    const end = fileSegments(file).at(-1)!;
    if (end.kind !== "gap") throw new Error("expected a gap");
    expect(gapLines(file, end.gap, 12, 12)).toEqual([{ kind: "ctx", oldNo: 11, newNo: 12, text: "a11" }]);
  });

  it("reveals from the top and the bottom of a gap and counts what stays hidden", () => {
    const between = fileSegments(file)[2]!;
    if (between.kind !== "gap") throw new Error("expected a gap");
    const shown = revealGap(file, between.gap, { top: 1, bottom: 2 });
    expect(shown.top.map((l) => l.text)).toEqual(["a5"]);
    expect(shown.bottom.map((l) => l.text)).toEqual(["a7", "a8"]);
    expect(shown.hidden).toBe(1);
    expect(revealGap(file, between.gap, { top: 10, bottom: 10 }).hidden).toBe(0);
  });
});

describe("wholeFileLines", () => {
  it("is the new file with the changes in place", () => {
    const lines = wholeFileLines(file);
    expect(lines.filter((l) => l.kind !== "del").map((l) => l.text)).toEqual(head.trimEnd().split("\n"));
    expect(lines.filter((l) => l.kind !== "add").map((l) => l.text)).toEqual(base.trimEnd().split("\n"));
  });

  it("counts lines without the final newline", () => {
    expect(lineCount(head)).toBe(12);
    expect(lineCount("x")).toBe(1);
    expect(lineCount("")).toBe(0);
  });
});

describe("the demo bundle's files", () => {
  it("have contents that match every hunk, line for line, on both sides", async () => {
    const { demoBundle } = await import("../demo/demo-bundle");
    const { parsePatch } = await import("../src/model/diff");
    let checked = 0;
    for (const f of demoBundle.files) {
      if (f.headContent === undefined) continue;
      const headLines = f.headContent.split("\n");
      const baseLines = f.baseContent?.split("\n");
      for (const h of f.hunks) {
        for (const line of parsePatch({ ...h, role: h.role ?? "code" })) {
          if (line.newNo !== undefined) expect(headLines[line.newNo - 1], `${f.path}:${line.newNo}`).toBe(line.text);
          if (line.oldNo !== undefined && baseLines)
            expect(baseLines[line.oldNo - 1], `${f.path} old:${line.oldNo}`).toBe(line.text);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(80);
  });
});

describe("fileSegments at the edges", () => {
  const gaps = (f: FileChange) => fileSegments(f).flatMap((s) => (s.kind === "gap" ? [s.gap] : []));

  it("numbers around a pure insert and a pure delete", () => {
    // Two lines inserted after old line 4; then old lines 8-9 deleted.
    const insert = hunk("i", 4, 0, 5, 2, ["+x", "+y"]);
    const remove = hunk("d", 8, 2, 9, 0, ["-p", "-q"]);
    const f: FileChange = { ...file, hunks: [insert, remove], headContent: "1\n2\n3\n4\nx\ny\n5\n6\n7\n8\n9\n" };
    expect(gaps(f)).toEqual([
      { id: "start~i", from: 1, to: 4, oldOffset: 0, position: "start" },
      { id: "i~d", from: 7, to: 9, oldOffset: -2, position: "between" },
      { id: "d~end", from: 10, to: 11, oldOffset: 0, position: "end" },
    ]);
  });

  it("handles a delete at the very start", () => {
    const f: FileChange = { ...file, hunks: [hunk("d", 1, 3, 0, 0, ["-a", "-b", "-c"])], headContent: "d\ne\n" };
    expect(gaps(f)).toEqual([{ id: "d~end", from: 1, to: 2, oldOffset: 3, position: "end" }]);
  });

  it("has nothing around a new or a deleted file, with or without contents", () => {
    const added = hunk("a", 0, 0, 1, 2, ["+a", "+b"]);
    const { headContent: _, ...noContent } = file;
    expect(gaps({ ...noContent, status: "added", hunks: [added] })).toEqual([]);
    expect(gaps({ ...noContent, status: "deleted", hunks: [hunk("x", 1, 2, 0, 0, ["-a", "-b"])] })).toEqual([]);
  });
});

describe("foldElsewhere", () => {
  it("folds other groups' changes with the unchanged lines around them into one stretch", () => {
    // Shown: the second change. Before it: lines 1, the first change (2–4) and 5–8.
    const parts = foldElsewhere(fileSegments(file, new Set(["h2"])));
    expect(parts.map((p) => p.kind)).toEqual(["elsewhere", "hunk", "gap"]);
    const [before] = parts;
    if (before?.kind !== "elsewhere") throw new Error("expected a folded stretch");
    expect(before.elsewhere.hunks.map((h) => h.id)).toEqual(["h1"]);
    expect(before.elsewhere.lines).toBe(8);
    expect(before.elsewhere.segments.map((s) => s.kind)).toEqual(["gap", "hunk", "gap"]);
  });

  it("leaves unchanged lines alone where no other group's change is", () => {
    const parts = foldElsewhere(fileSegments(file));
    expect(parts.map((p) => p.kind)).toEqual(["gap", "hunk", "gap", "hunk", "gap"]);
  });
});
