import { createStore } from "zustand";
import { describe, expect, it } from "vitest";
import { sameLines, type CodeLine } from "../src/model/diff";
import { isPicked, toggleUsage, type ViewState } from "../src/code/useLineCommenting";

// What a code view shows besides its code, and when its lines count as unchanged.

const view = () => createStore<ViewState>(() => ({ target: null, openUsages: new Set(), draft: "" }));

describe("a code view's own state", () => {
  it("opens and closes a declaration's places", () => {
    const store = view();
    toggleUsage(store, 12);
    toggleUsage(store, 40);
    expect([...store.getState().openUsages]).toEqual([12, 40]);
    toggleUsage(store, 12);
    expect([...store.getState().openUsages]).toEqual([40]);
  });

  it("picks the lines of the range on its side, whichever way it was dragged", () => {
    const target = { side: "new" as const, anchor: 9, end: 7, phase: "writing" as const };
    expect(isPicked(target, [{ side: "new", no: 8 }])).toBe(true);
    expect(isPicked(target, [{ side: "old", no: 8 }])).toBe(false);
    expect(isPicked(target, [{ side: "new", no: 10 }])).toBe(false);
    expect(isPicked(null, [{ side: "new", no: 8 }])).toBe(false);
  });
});

describe("sameLines", () => {
  const lines: CodeLine[] = [
    { kind: "ctx", oldNo: 1, newNo: 1, text: "a" },
    { kind: "add", newNo: 2, text: "b" },
  ];

  it("counts lines built anew from the same code as the same", () => {
    expect(sameLines(lines, structuredClone(lines))).toBe(true);
  });

  it("tells changed text, numbers, kind and marks apart", () => {
    const changed = (patch: Partial<CodeLine>) => [lines[0]!, { ...lines[1]!, ...patch }];
    expect(sameLines(lines, changed({ text: "c" }))).toBe(false);
    expect(sameLines(lines, changed({ newNo: 3 }))).toBe(false);
    expect(sameLines(lines, changed({ kind: "del" }))).toBe(false);
    expect(sameLines(lines, changed({ marked: true }))).toBe(false);
    expect(sameLines(lines, lines.slice(0, 1))).toBe(false);
  });
});
