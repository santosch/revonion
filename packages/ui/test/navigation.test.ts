import { parseBundle, type ReviewBundle } from "@onion-review/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { codeWidth, toSplitRows, type CodeLine } from "../src/model/diff";
import { buildPath, decisionsOn, stepForQuestion, stepKey } from "../src/model/path";
import { buildModel } from "../src/model/review-model";
import { resolveShortcut } from "../src/model/shortcuts";

function demo(): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

describe("buildPath", () => {
  it("walks each layer: intro, groups or decisions, checkpoint; then the summary", () => {
    const path = buildPath(buildModel(demo())).map(stepKey);
    expect(path).toEqual([
      "intro:big-picture",
      "decision:q-scope-prerender",
      "decision:q-scope-rename",
      "checkpoint:big-picture",
      "intro:architecture",
      // only groups with structure or decisions on this layer
      "group:architecture:g-model",
      "group:architecture:g-job",
      "group:architecture:g-api",
      "group:architecture:g-ui",
      "checkpoint:architecture",
      "intro:details",
      // every group, in reading order
      "group:details:g-model",
      "group:details:g-job",
      "group:details:g-api",
      "group:details:g-ui",
      "group:details:g-rename",
      "group:details:g-lockfile",
      "checkpoint:details",
      "summary",
    ]);
  });

  it("puts a group's decisions on its page, highest priority first", () => {
    const model = buildModel(demo());
    const path = buildPath(model);
    const jobDetails = path.find((s) => stepKey(s) === "group:details:g-job")!;
    expect(decisionsOn(model, jobDetails).map((q) => q.id)).toEqual([
      "q-risk-instances",
      "q-atypical-errors",
      "q-evidence-job",
    ]);
    const auth = model.questionById.get("q-risk-auth")!;
    expect(stepKey(path[stepForQuestion(path, auth)]!)).toBe("group:details:g-api");
  });
});

describe("toSplitRows", () => {
  const line = (kind: CodeLine["kind"], text: string): CodeLine => ({ kind, text });

  it("pairs removed lines with the added lines after them", () => {
    const lines = [
      line("ctx", "a"),
      line("del", "b"),
      line("del", "c"),
      line("add", "B"),
      line("ctx", "d"),
      line("add", "e"),
    ];
    expect(toSplitRows(lines)).toEqual([
      { left: 0, right: 0 },
      { left: 1, right: 3 },
      { left: 2 },
      { left: 4, right: 4 },
      { right: 5 },
    ]);
  });
});

describe("codeWidth", () => {
  it("measures the longest line in monospace columns, with tabs expanded to the next stop", () => {
    const lines: CodeLine[] = [
      { kind: "ctx", text: "short" },
      { kind: "add", text: "\tindented" }, // 4 + 8
      { kind: "del", text: "ab\tc" }, // 2 → tab to 4, + 1
    ];
    expect(codeWidth(lines)).toBe(12);
  });
});

describe("resolveShortcut", () => {
  const key = (k: string, extra: Partial<Parameters<typeof resolveShortcut>[0]> = {}) =>
    resolveShortcut({ key: k, ctrlKey: false, metaKey: false, altKey: false, inTextField: false, ...extra });

  it("maps keys to actions", () => {
    expect(key("ArrowRight")).toEqual({ type: "next" });
    expect(key("k")).toEqual({ type: "previous" });
    expect(key("3")).toEqual({ type: "choose", option: 2 });
    expect(key("d")).toEqual({ type: "toggle-diff" });
    expect(key("?")).toEqual({ type: "help" });
    expect(key("x")).toBeNull();
  });

  it("leaves typing alone in text fields, except Escape and Ctrl+Enter", () => {
    expect(key("j", { inTextField: true })).toBeNull();
    expect(key("1", { inTextField: true })).toBeNull();
    expect(key("Escape", { inTextField: true })).toEqual({ type: "leave-field" });
    expect(key("Enter", { inTextField: true, ctrlKey: true })).toEqual({ type: "next" });
  });

  it("ignores keys with modifiers, so browser shortcuts keep working", () => {
    expect(key("ArrowLeft", { altKey: true })).toBeNull();
    expect(key("r", { ctrlKey: true })).toBeNull();
  });
});
