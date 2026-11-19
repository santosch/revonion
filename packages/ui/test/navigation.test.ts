import { parseBundle, type ReviewBundle } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { descriptionMarkdown } from "../src/model/description";
import { codeWidth, toSplitRows, type CodeLine } from "../src/model/diff";
import {
  buildPath,
  groupDecisionSteps,
  parentOf,
  sidebarLines,
  stepForQuestion,
  stepKey,
  trail,
} from "../src/model/path";
import { buildModel } from "../src/model/review-model";
import { resolveShortcut } from "../src/model/shortcuts";

function demo(): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

describe("buildPath", () => {
  it("walks the big picture, the structure, then each group with its decisions and details, then the harmless groups", () => {
    const path = buildPath(buildModel(demo())).map(stepKey);
    expect(path).toEqual([
      "big-picture",
      "decision:q-scope-prerender",
      "decision:q-scope-rename",
      "structure",
      "group:g-model",
      "decision:q-pattern-status",
      "details:g-model",
      "decision:q-risk-backfill",
      "group:g-job",
      "decision:q-pattern-job",
      "details:g-job",
      "decision:q-risk-instances",
      "decision:q-atypical-errors",
      "decision:q-evidence-job",
      "group:g-api",
      "details:g-api",
      "decision:q-risk-auth",
      "decision:q-feedback-id",
      // routine: its page only, the code folded on it
      "group:g-ui",
      // proven harmless, together at the end
      "harmless",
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
    expect(stepKey(path[stepForQuestion(path, "q-risk-auth")]!)).toBe("decision:q-risk-auth");
  });

  it("nests pages for the sidebar and names them in the breadcrumbs", () => {
    const model = buildModel(demo());
    const path = buildPath(model);
    const at = (key: string) => path.findIndex((s) => stepKey(s) === key);
    expect(parentOf(path, at("decision:q-atypical-errors"))).toBe(at("details:g-job"));
    expect(parentOf(path, at("details:g-job"))).toBe(at("group:g-job"));
    expect(parentOf(path, at("decision:q-pattern-job"))).toBe(at("group:g-job"));
    expect(parentOf(path, at("decision:q-scope-rename"))).toBe(at("big-picture"));
    expect(parentOf(path, at("group:g-job"))).toBeUndefined();
    expect(trail(model, path, at("decision:q-atypical-errors")).map((c) => c.label)).toEqual([
      "Background job renders invoice PDFs",
      "Code",
      model.questionById.get("q-atypical-errors")!.title,
    ]);
  });

  it("heads the groups and, apart from them, the review's end in the sidebar", () => {
    const model = buildModel(demo());
    const path = buildPath(model);
    const lines = sidebarLines(model, path, 0).map((line) =>
      line.kind === "heading" ? `# ${line.label}` : stepKey(path[line.index]!)
    );
    const top = lines.filter((l) => l.startsWith("# ") || !l.startsWith("decision:"));
    expect(top.slice(top.indexOf("# Groups") - 2, top.indexOf("# Groups") + 1)).toEqual([
      "big-picture",
      "structure",
      "# Groups",
    ]);
    expect(top.slice(-3)).toEqual(["# Finish", "harmless", "summary"]);

    // A decision about code of the PR as a whole comes after the groups, under a heading of its own.
    const bundle = demo();
    const prWide = {
      ...bundle,
      questions: bundle.questions.map((q) => (q.id === "q-risk-auth" ? { ...q, groupId: undefined } : q)),
    };
    const wholeModel = buildModel(prWide);
    const wholePath = buildPath(wholeModel);
    const tail = sidebarLines(wholeModel, wholePath, 0)
      .map((line) => (line.kind === "heading" ? `# ${line.label}` : stepKey(wholePath[line.index]!)))
      .slice(-5);
    expect(tail).toEqual(["# Across the PR", "decision:q-risk-auth", "# Finish", "harmless", "summary"]);
  });

  it("asks a routine group's code decisions right after its page, which has no code page", () => {
    const bundle = demo();
    const moved = {
      ...bundle,
      questions: bundle.questions.map((q) => (q.id === "q-risk-auth" ? { ...q, groupId: "g-ui" } : q)),
    };
    const path = buildPath(buildModel(moved));
    const keys = path.map(stepKey);
    expect(keys.slice(keys.indexOf("group:g-ui"), keys.indexOf("group:g-ui") + 2)).toEqual([
      "group:g-ui",
      "decision:q-risk-auth",
    ]);
    expect(keys).not.toContain("details:g-ui");
    expect(parentOf(path, keys.indexOf("decision:q-risk-auth"))).toBe(keys.indexOf("group:g-ui"));
  });

  it("puts a section before the group in the breadcrumbs from six groups on", () => {
    const bundle = demo();
    const sectioned = (groups: typeof bundle.groups) => {
      const model = buildModel({ ...bundle, groups: groups.map((g) => ({ ...g, section: "Invoices" })) });
      const path = buildPath(model);
      return trail(
        model,
        path,
        path.findIndex((s) => stepKey(s) === "group:g-job")
      )[0]!.label;
    };
    // Four groups are walked in the demo (two are proven harmless): too few for sections.
    expect(sectioned(bundle.groups)).not.toBe("Invoices");
    const ui = bundle.groups.find((g) => g.id === "g-ui")!;
    const extra = (n: number) => ({ ...ui, id: `g-extra-${n}`, order: 10 + n });
    expect(sectioned([...bundle.groups, extra(1)])).not.toBe("Invoices");
    expect(sectioned([...bundle.groups, extra(1), extra(2)])).toBe("Invoices");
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

describe("descriptionMarkdown", () => {
  const withBody = (body: string) => {
    const bundle = demo();
    return { ...bundle, pr: { ...bundle.pr, body } };
  };
  const src = "https://github.com/user-attachments/assets/demo-screenshot.png";

  it("turns HTML images into Markdown, swaps in the downloaded copy and leaves code alone", () => {
    const md = descriptionMarkdown(
      withBody(`<img width='10' alt='Shot' src='${src}' />\n\n![b](${src} "title")\n\n\`<img src="x">\``)
    );
    expect(md).toContain("![Shot](data:image/svg+xml");
    expect(md).toContain("![b](data:image/svg+xml");
    expect(md).toContain('`<img src="x">`');
  });

  it("reads src, not data-src", () => {
    expect(descriptionMarkdown(withBody(`<img data-src="nope" src="${src}">`))).toContain("data:image/svg+xml");
  });
});
