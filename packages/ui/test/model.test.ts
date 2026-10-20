import { parseBundle, type ReviewBundle } from "@onion-review/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import {
  answersMatchBundle,
  emptyAnswers,
  findAnswer,
  layerStatus,
  progress,
  setAnswer,
  setLayerStatus,
  stoppedAt,
  visitGroup,
} from "../src/model/answers";
import { anchorExcerpt, parsePatch } from "../src/model/diff";
import { answersToMarkdown } from "../src/model/markdown-export";
import { buildModel, groupFiles, groupStats } from "../src/model/review-model";
import { memoryAnswerStore } from "../src/model/stores";

function demo(): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

const now = new Date("2026-10-21T10:00:00.000Z");

describe("demo bundle", () => {
  it("is valid, including all references", () => {
    const parsed = parseBundle(demoBundle);
    expect(parsed.ok ? "ok" : parsed.error).toBe("ok");
  });

  it("anchors point at the lines they describe", () => {
    const model = buildModel(demo());
    const auth = model.questionById.get("q-risk-auth")!;
    const routeAnchor = auth.anchors[0]!;
    const excerpt = anchorExcerpt(parsePatch(model.hunkById.get(routeAnchor.hunkId!)!.hunk), routeAnchor);
    expect(excerpt.filter((l) => l.marked).map((l) => l.text)).toEqual([
      `router.get("/orders/:id/invoice.pdf", getInvoicePdf);`,
    ]);
  });
});

describe("buildModel", () => {
  it("sorts groups by order and questions by priority", () => {
    const model = buildModel(demo());
    expect(model.groups.map((g) => g.id)).toEqual(["g-model", "g-job", "g-api", "g-ui", "g-rename", "g-lockfile"]);
    expect(model.questionsByLayer.details[0]?.id).toBe("q-risk-auth");
  });

  it("collects a group's hunks per file in bundle order", () => {
    const model = buildModel(demo());
    const job = model.groupById.get("g-job")!;
    expect(groupFiles(model, job).map((f) => f.file.path)).toEqual([
      "package.json",
      "src/invoices/render-job.ts",
      "src/invoices/render-job.test.ts",
      "src/server.ts",
    ]);
    expect(groupStats(model, model.groupById.get("g-rename")!)).toEqual({ files: 2, additions: 3, deletions: 3 });
  });
});

describe("parsePatch", () => {
  it("numbers old and new lines", () => {
    const lines = parsePatch({
      id: "h",
      oldStart: 10,
      oldLines: 3,
      newStart: 20,
      newLines: 3,
      patch: " a\n-b\n+c\n d\n\\ No newline at end of file",
      role: "code",
    });
    expect(lines).toEqual([
      { kind: "ctx", oldNo: 10, newNo: 20, text: "a" },
      { kind: "del", oldNo: 11, text: "b" },
      { kind: "add", newNo: 21, text: "c" },
      { kind: "ctx", oldNo: 12, newNo: 22, text: "d" },
    ]);
  });
});

describe("answers", () => {
  it("records, changes and clears an answer", () => {
    const bundle = demo();
    let answers = emptyAnswers(bundle);
    answers = setAnswer(answers, "q-risk-auth", { optionId: "auth" }, now);
    answers = setAnswer(answers, "q-risk-auth", { comment: "withAuth + ownership" }, now);
    expect(findAnswer(answers, "q-risk-auth")).toMatchObject({ optionId: "auth", comment: "withAuth + ownership" });

    answers = setAnswer(answers, "q-risk-auth", { optionId: undefined, comment: "" }, now);
    expect(findAnswer(answers, "q-risk-auth")).toBeUndefined();
  });

  it("tracks group visits and layer status", () => {
    const bundle = demo();
    let answers = visitGroup(emptyAnswers(bundle), "g-rename", "skimmed", now);
    answers = setLayerStatus(answers, "big-picture", "stopped", now, "Decide the approach first");
    expect(stoppedAt(answers)).toBe("big-picture");
    expect(layerStatus(answers, "big-picture")?.note).toBe("Decide the approach first");

    answers = visitGroup(setLayerStatus(answers, "big-picture", null, now), "g-rename", null, now);
    expect(stoppedAt(answers)).toBeUndefined();
    expect(answers.groupVisits).toEqual([]);
  });

  it("computes progress per layer", () => {
    const bundle = demo();
    const model = buildModel(bundle);
    let answers = setAnswer(emptyAnswers(bundle), "q-scope-rename", { optionId: "split" }, now);
    answers = visitGroup(answers, "g-lockfile", "skimmed", now);
    const p = progress(model, answers);
    expect(p.questions).toEqual({ answered: 1, total: 10 });
    expect(p.layers["big-picture"]).toEqual({ answered: 1, total: 2 });
    expect(p.groups).toEqual({ visited: 1, total: 6 });
  });

  it("only applies saved answers to the same PR, round and commit", () => {
    const bundle = demo();
    const answers = emptyAnswers(bundle);
    expect(answersMatchBundle(answers, bundle)).toBe(true);
    expect(answersMatchBundle({ ...answers, headSha: "0000000" }, bundle)).toBe(false);
    expect(answersMatchBundle({ ...answers, round: 1 }, bundle)).toBe(false);
  });

  it("round-trips through a memory store", async () => {
    const store = memoryAnswerStore();
    const answers = emptyAnswers(demo());
    await store.save(answers);
    expect(await store.load()).toBe(answers);
  });
});

describe("answersToMarkdown", () => {
  it("lists answers per layer with option, comment and location", () => {
    const bundle = demo();
    let answers = setAnswer(
      emptyAnswers(bundle),
      "q-risk-auth",
      { optionId: "auth", comment: "Must not ship public." },
      now
    );
    answers = setLayerStatus(answers, "big-picture", "done", now);
    const markdown = answersToMarkdown(buildModel(bundle), answers);
    expect(markdown).toContain("## onion-review · acme/shop#482 · round 2");
    expect(markdown).toContain("### 1 · Big picture (✅ done)");
    expect(markdown).toContain("- **Invoice route isn't behind withAuth** (`src/api/router.ts:15`)");
    expect(markdown).toContain("  → No, add withAuth and an ownership check");
    expect(markdown).toContain("  Must not ship public.");
  });
});
