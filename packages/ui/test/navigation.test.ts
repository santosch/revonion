import { parseBundle, type ReviewBundle } from "@onion-review/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { codeWidth, toSplitRows, type CodeLine } from "../src/model/diff";
import { buildPath, groupDecisionSteps, stepForQuestion, stepKey, stepPosition } from "../src/model/path";
import { buildModel, relatedQuestions } from "../src/model/review-model";
import { resolveShortcut } from "../src/model/shortcuts";

function demo(): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

describe("buildPath", () => {
  it("walks each layer: intro, each group's page and then its decisions, checkpoint; then the summary", () => {
    const path = buildPath(buildModel(demo())).map(stepKey);
    expect(path).toEqual([
      "intro:big-picture",
      "decision:q-scope-prerender",
      "decision:q-scope-rename",
      "checkpoint:big-picture",
      "intro:architecture",
      // only groups with structure or decisions on this layer
      "group:architecture:g-model",
      "decision:q-pattern-status",
      "group:architecture:g-job",
      "decision:q-pattern-job",
      "group:architecture:g-api",
      "group:architecture:g-ui",
      "checkpoint:architecture",
      "intro:details",
      // every group, in reading order, each followed by its decisions
      "group:details:g-model",
      "decision:q-risk-backfill",
      "group:details:g-job",
      "decision:q-risk-instances",
      "decision:q-atypical-errors",
      "decision:q-evidence-job",
      "group:details:g-api",
      "decision:q-risk-auth",
      "decision:q-feedback-id",
      "group:details:g-ui",
      "group:details:g-rename",
      "group:details:g-lockfile",
      "checkpoint:details",
      "summary",
    ]);
  });

  it("knows each group's decision pages and where each question is asked", () => {
    const model = buildModel(demo());
    const path = buildPath(model);
    expect(groupDecisionSteps(path, "g-job", "details").map(({ step }) => stepKey(step))).toEqual([
      "decision:q-risk-instances",
      "decision:q-atypical-errors",
      "decision:q-evidence-job",
    ]);
    const auth = model.questionById.get("q-risk-auth")!;
    expect(stepKey(path[stepForQuestion(path, auth)]!)).toBe("decision:q-risk-auth");
  });

  it("numbers groups among the layer's groups and decisions among their group's", () => {
    const path = buildPath(buildModel(demo()));
    const find = (key: string) => path.find((s) => stepKey(s) === key)!;
    expect(stepPosition(path, find("group:details:g-job"))).toEqual({ number: 2, total: 6 });
    expect(stepPosition(path, find("decision:q-atypical-errors"))).toEqual({ number: 2, total: 3 });
    expect(stepPosition(path, find("summary"))).toBeUndefined();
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

describe("topics", () => {
  it("keeps the decisions of a topic together, at the rank of the most important one", () => {
    const bundle = demo();
    const at = (id: string, priority: number, topic?: string) => {
      const q = bundle.questions.find((x) => x.id === id)!;
      Object.assign(q, { priority, layer: "details", groupId: "g-job" }, topic ? { topic } : {});
      if (!topic) delete (q as { topic?: string }).topic;
    };
    at("q-risk-instances", 75, "T");
    at("q-atypical-errors", 70);
    at("q-evidence-job", 20, "T");
    const model = buildModel(bundle);
    const order = model.questionsByGroup
      .get("g-job")!
      .filter((q) => q.layer === "details")
      .map((q) => q.id);
    expect(order.indexOf("q-evidence-job")).toBe(order.indexOf("q-risk-instances") + 1);
    expect(order.indexOf("q-atypical-errors")).toBeGreaterThan(order.indexOf("q-evidence-job"));
    expect(relatedQuestions(model, model.questionById.get("q-risk-instances")!).map((q) => q.id)).toEqual([
      "q-evidence-job",
    ]);
  });

  it("links the decisions of a topic across layers", () => {
    const model = buildModel(demo());
    expect(relatedQuestions(model, model.questionById.get("q-risk-instances")!).map((q) => q.id)).toEqual([
      "q-pattern-job",
    ]);
    expect(relatedQuestions(model, model.questionById.get("q-risk-auth")!)).toEqual([]);
  });
});
