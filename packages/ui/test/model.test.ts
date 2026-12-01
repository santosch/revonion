import { parseBundle, type ReviewBundle } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import {
  answersMatchBundle,
  emptyAnswers,
  findAnswer,
  mergeAnswers,
  progress,
  respondToWarning,
  sameAnswers,
  setAnswer,
  setStop,
  visitGroup,
  warningState,
} from "../src/model/answers";
import { anchorExcerpt, parsePatch, snippetWithChanges, withoutWhitespaceChanges } from "../src/model/diff";
import { DEFAULT_DIFF_OPTIONS, loadDiffOptions, saveDiffOptions, writePreference } from "../src/model/preferences";
import { buildModel, groupFiles, groupStats } from "../src/model/review-model";
import {
  AnswersChanged,
  dropUnsaved,
  keepUnsaved,
  localStorageAnswerStore,
  memoryAnswerStore,
  readUnsaved,
} from "../src/model/stores";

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

describe("snippetWithChanges", () => {
  // New lines 5–12; one change replaces line 7 (old 9–10), one adds line 11 after old line 13.
  const snippet = { path: "f.ts", startLine: 5, code: "e\nf\nG\nh\ni\nj\nK\nl", ref: "head" as const };
  const hunks = [
    {
      id: "a",
      oldStart: 8,
      oldLines: 4,
      newStart: 6,
      newLines: 3,
      patch: " f\n-g1\n-g2\n+G\n h",
      role: "code" as const,
    },
    { id: "b", oldStart: 13, oldLines: 0, newStart: 11, newLines: 1, patch: "+K", role: "code" as const },
    { id: "c", oldStart: 40, oldLines: 1, newStart: 38, newLines: 1, patch: "-x\n+y", role: "code" as const },
  ];

  it("puts the PR's changes in the snippet's lines, numbering the rest on both sides", () => {
    expect(snippetWithChanges(snippet, hunks)).toEqual([
      { kind: "ctx", newNo: 5, oldNo: 7, text: "e" },
      { kind: "ctx", oldNo: 8, newNo: 6, text: "f" },
      { kind: "del", oldNo: 9, text: "g1" },
      { kind: "del", oldNo: 10, text: "g2" },
      { kind: "add", newNo: 7, text: "G" },
      { kind: "ctx", oldNo: 11, newNo: 8, text: "h" },
      { kind: "ctx", newNo: 9, oldNo: 12, text: "i" },
      { kind: "ctx", newNo: 10, oldNo: 13, text: "j" },
      { kind: "add", newNo: 11, text: "K" },
      { kind: "ctx", newNo: 12, oldNo: 14, text: "l" },
    ]);
  });

  it("is null where the PR changes none of the snippet's lines", () => {
    expect(snippetWithChanges({ ...snippet, startLine: 100 }, hunks)).toBeNull();
  });

  it("marks removed lines between the anchored ones", () => {
    const lines = snippetWithChanges(snippet, hunks)!;
    const excerpt = anchorExcerpt(lines, { path: "f.ts", side: "new", startLine: 7, endLine: 7 }, 1);
    expect(excerpt.filter((l) => l.marked).map((l) => l.text)).toEqual(["G"]);
    const wider = anchorExcerpt(lines, { path: "f.ts", side: "new", startLine: 6, endLine: 8 }, 0);
    expect(wider.map((l) => [l.text, l.marked])).toEqual([
      ["f", true],
      ["g1", true],
      ["g2", true],
      ["G", true],
      ["h", true],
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

  it("tracks group visits and the stop", () => {
    const bundle = demo();
    let answers = visitGroup(emptyAnswers(bundle), "g-rename", "skimmed", now);
    answers = setStop(answers, { where: "Big picture", note: "Decide the approach first" }, now);
    expect(answers.stop).toMatchObject({ where: "Big picture", note: "Decide the approach first" });

    answers = visitGroup(setStop(answers, null, now), "g-rename", null, now);
    expect(answers.stop).toBeUndefined();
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
    expect(await store.load()).toEqual({ ...answers, revision: 1 });
  });
});

describe("warnings", () => {
  const bundle = demo();
  const [warning] = bundle.warnings;

  it("are grouped by their group, in order", () => {
    expect(
      buildModel(bundle)
        .warningsByGroup.get("g-job")
        ?.map((w) => w.id)
    ).toEqual(["w-pdf-unchecked", "w-job-instances", "w-job-error-log"]);
  });

  it("are open until dismissed or commented on, and open again when their comment is deleted", () => {
    let answers = emptyAnswers(bundle);
    expect(warningState(answers, warning!)).toBe("open");
    answers = respondToWarning(answers, warning!.id, { state: "dismissed" }, now);
    expect(warningState(answers, warning!)).toBe("dismissed");
    answers = respondToWarning(answers, warning!.id, null, now);
    expect(warningState(answers, warning!)).toBe("open");

    answers = respondToWarning(answers, warning!.id, { state: "commented", lineCommentId: "c1" }, now);
    // The comment doesn't exist (yet, or any more): the warning counts as open.
    expect(warningState(answers, warning!)).toBe("open");
    const { path, side, startLine, endLine } = warning!.anchor;
    answers = {
      ...answers,
      lineComments: [{ id: "c1", path, side, startLine, endLine, body: "…", createdAt: now.toISOString() }],
    };
    expect(warningState(answers, warning!)).toBe("commented");
    expect(answers.warnings).toHaveLength(1);
  });
});

describe("answers saved from two front ends", () => {
  const bundle = demo();
  const at = "2026-11-17T10:00:00.000Z";
  const later = "2026-11-17T11:00:00.000Z";
  const comment = (id: string, body: string) => ({
    id,
    path: "src/api/orders/invoice.ts",
    side: "new" as const,
    startLine: 9,
    endLine: 9,
    body,
    createdAt: at,
  });
  const base = {
    ...setAnswer(emptyAnswers(bundle), "q-risk-auth", { optionId: "auth" }, new Date(at)),
    revision: 3,
    lineComments: [comment("c1", "Keep"), comment("c2", "Edit me")],
  };

  it("keeps what each side changed, and what one side removed stays removed", () => {
    // Here: q-risk-backfill answered, c1 deleted, q-risk-auth changed.
    let mine = setAnswer(base, "q-risk-backfill", { optionId: "o1" }, new Date(later));
    mine = {
      ...setAnswer(mine, "q-risk-auth", { optionId: "both" }, new Date(later)),
      lineComments: [base.lineComments[1]!],
    };
    // Elsewhere: q-scope-rename answered, c2 edited, q-risk-auth changed too, a summary written.
    let theirs = setAnswer(base, "q-scope-rename", { optionId: "split" }, new Date(later));
    theirs = setAnswer(theirs, "q-risk-auth", { optionId: "withauth" }, new Date(later));
    theirs = {
      ...theirs,
      revision: 4,
      summary: "Thanks!",
      lineComments: [comment("c1", "Keep"), comment("c2", "Edited elsewhere")],
    };

    const merged = mergeAnswers(base, mine, theirs);
    expect(merged.revision).toBe(4);
    expect(Object.fromEntries(merged.answers.map((a) => [a.questionId, a.optionId]))).toEqual({
      "q-risk-auth": "both", // changed on both sides: this front end's answer
      "q-risk-backfill": "o1",
      "q-scope-rename": "split",
    });
    expect(merged.lineComments.map((c) => [c.id, c.body])).toEqual([["c2", "Edited elsewhere"]]);
    expect(merged.summary).toBe("Thanks!");
  });

  it("takes everything from both sides when no stored answers were known", () => {
    const mine = { ...emptyAnswers(bundle), summary: "Mine" };
    const theirs = {
      ...setAnswer(emptyAnswers(bundle), "q-risk-auth", { optionId: "auth" }, new Date(at)),
      revision: 1,
    };
    const merged = mergeAnswers(null, mine, theirs);
    expect(merged.summary).toBe("Mine");
    expect(merged.answers.map((a) => a.questionId)).toEqual(["q-risk-auth"]);
    expect(sameAnswers(merged, { ...merged, revision: 9 })).toBe(true);
  });

  it("are stored only on top of the stored revision", async () => {
    const store = memoryAnswerStore();
    const first = await store.save(emptyAnswers(bundle));
    expect(first?.revision).toBe(1);
    const stale = store.save(emptyAnswers(bundle));
    await expect(stale).rejects.toBeInstanceOf(AnswersChanged);
    await expect(stale).rejects.toMatchObject({ current: { revision: 1 } });
    expect((await store.save({ ...emptyAnswers(bundle), revision: 1 }))?.revision).toBe(2);
  });

  it("that couldn't be saved are kept in the browser until they are", () => {
    const kept = new Map<string, string>();
    const before = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    } as unknown as Storage;
    try {
      const stored = { ...emptyAnswers(bundle), revision: 3 };
      const mine = { ...stored, summary: "Looks good" };
      expect(readUnsaved(bundle)).toBeNull();
      expect(keepUnsaved(bundle, { base: stored, answers: mine })).toBe(true);
      expect(readUnsaved(bundle)).toEqual({ base: stored, answers: mine });
      dropUnsaved(bundle);
      expect(readUnsaved(bundle)).toBeNull();
    } finally {
      globalThis.localStorage = before;
    }
  });

  it("are kept in the page's memory from the first time browser storage refuses to write", async () => {
    const kept = new Map<string, string>();
    const before = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (kept.size > 0) throw new Error("QuotaExceededError");
        kept.set(key, value);
      },
    } as unknown as Storage;
    try {
      const store = localStorageAnswerStore("k");
      let answers = await store.save(emptyAnswers(bundle));
      // Storage is full from here on: each save builds on the one before, none is refused.
      for (let i = 0; i < 3; i++) answers = await store.save(answers!);
      expect(answers?.revision).toBe(4);
      expect((await store.load())?.revision).toBe(4);
    } finally {
      globalThis.localStorage = before;
    }
  });
});

describe("withoutWhitespaceChanges", () => {
  const lines = parsePatch({
    id: "h",
    oldStart: 1,
    oldLines: 4,
    newStart: 1,
    newLines: 4,
    patch: " if (a) {\n-  run(x,y);\n-  stop();\n+    run(x, y);\n+    halt();\n }",
    role: "code",
  });

  it("shows lines that differ only in whitespace as unchanged, the rest as changed", () => {
    expect(withoutWhitespaceChanges(lines, false)).toEqual([
      { kind: "ctx", oldNo: 1, newNo: 1, text: "if (a) {" },
      { kind: "ctx", oldNo: 2, newNo: 2, text: "    run(x, y);" },
      { kind: "del", oldNo: 3, text: "  stop();" },
      { kind: "add", newNo: 3, text: "    halt();" },
      { kind: "ctx", oldNo: 4, newNo: 4, text: "}" },
    ]);
  });

  it("keeps a change in indentation where indentation counts", () => {
    expect(withoutWhitespaceChanges(lines, true).map((l) => l.kind)).toEqual([
      "ctx",
      "del",
      "del",
      "add",
      "add",
      "ctx",
    ]);
  });
});

describe("diff options", () => {
  it("are all on unless the viewer turned one off, and unknown values fall back", () => {
    writePreference("revonion:diff-options", "not json");
    expect(loadDiffOptions()).toEqual(DEFAULT_DIFF_OPTIONS);
    saveDiffOptions({ ...DEFAULT_DIFF_OPTIONS, showMoves: false });
    expect(loadDiffOptions()).toEqual({ ...DEFAULT_DIFF_OPTIONS, showMoves: false });
    writePreference("revonion:diff-options", JSON.stringify({ usageCounts: "no", hideWhitespace: false }));
    expect(loadDiffOptions()).toEqual({ ...DEFAULT_DIFF_OPTIONS, hideWhitespace: false });
  });
});
