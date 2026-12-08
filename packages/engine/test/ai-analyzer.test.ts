import { join } from "node:path";
import { writeFileSync } from "node:fs";
import {
  findReferenceProblems,
  SCHEMA_VERSION,
  type Evidence,
  type Group,
  type PullRequest,
  type Question,
} from "@revonion/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { aiAnalyzer, needingYou, sectioned, type Pass, type PassAnswer } from "../src/ai/ai-analyzer.ts";
import { ModelError, type ModelRequest, type Runtime } from "../src/ai/runtime.ts";
import type {
  AcrossOutput,
  EditOutput,
  FeedbackOutput,
  InvestigateOutput,
  MapOutput,
  PolishOutput,
} from "../src/ai/schemas.ts";
import { generate } from "../src/generate.ts";
import type { GitHubSource, ReviewThread } from "../src/github.ts";
import { TestRepo } from "./helpers.ts";

/** The hunk ids the map prompt shows, per file, as the model would read them. */
function hunksIn(prompt: string): Map<string, string[]> {
  const files = new Map<string, string[]>();
  let file = "";
  for (const line of prompt.split("\n")) {
    const heading = /^### (\S+):/.exec(line);
    if (heading) file = heading[1]!;
    const hunk = /^#### hunk (h-[0-9a-f]+)/.exec(line);
    if (hunk) files.set(file, [...(files.get(file) ?? []), hunk[1]!]);
  }
  return files;
}

type Script = {
  map?: (hunks: Map<string, string[]>) => MapOutput;
  /** Investigations of groups the map guessed need you. */
  investigate?: (request: ModelRequest) => InvestigateOutput;
  /** Investigations of the other groups; they keep the map's guess and find nothing unless scripted. */
  investigateOthers?: (request: ModelRequest) => InvestigateOutput;
  glance?: (request: ModelRequest) => InvestigateOutput;
  patterns?: (request: ModelRequest) => AcrossOutput;
  evidence?: (request: ModelRequest) => AcrossOutput;
  edit?: (request: ModelRequest) => EditOutput;
  feedback?: (request: ModelRequest) => FeedbackOutput;
  polish?: (request: ModelRequest) => PolishOutput;
};

/** A runtime that answers each pass from a script and records what it was asked. */
function scripted(script: Script, cost = 0.1) {
  const requests: ModelRequest[] = [];
  const runtime: Runtime = {
    name: "scripted",
    defaultModel: "test-default",
    async run(request) {
      requests.push(request);
      const run = {
        pass: request.pass,
        model: request.model,
        costUsd: cost,
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        durationMs: 1,
      };
      // The passes across the PR find nothing unless a test says otherwise; a look at a group the
      // map didn't guess needs you keeps the guess.
      const nothing = () => ({ questions: [], warnings: [] });
      const guess = (r: ModelRequest) => {
        const first = /First guess from the diff alone: (\S+), because: (.*)/.exec(r.prompt);
        const trivial = /Judged trivial from the diff alone, because: (.*)/.exec(r.prompt);
        return emptyInvestigation(
          first
            ? { triage: first[1] as InvestigateOutput["triage"], triageReason: first[2]! }
            : { triage: "trivial", triageReason: trivial?.[1] ?? "" }
        );
      };
      const others = /First guess from the diff alone: needs-you/.test(request.prompt)
        ? script.investigate
        : (script.investigateOthers ?? guess);
      const answer = (
        {
          patterns: nothing,
          evidence: nothing,
          glance: guess,
          ...script,
          investigate: request.pass === "investigate" ? others : script.investigate,
        } as Record<string, ((arg: never) => unknown) | undefined>
      )[request.pass];
      if (!answer) throw new ModelError(`no answer for ${request.pass}`, run);
      return { output: answer((request.pass === "map" ? hunksIn(request.prompt) : request) as never), run };
    },
  };
  return { runtime, requests };
}

const options = (labels: string[]) =>
  labels.map((label, i) => ({
    label,
    description: "",
    outcome: i === 0 ? ("fine" as const) : ("change" as const),
    stopsReview: false,
    combines: [] as string[],
  }));

const emptyInvestigation = (patch: Partial<InvestigateOutput> = {}): InvestigateOutput => ({
  triage: "needs-you",
  triageReason: "Serves customer documents.",
  outline: [],
  questions: [],
  warnings: [],
  ...patch,
});

/** A conversation on a line of the invoice route, written on `commit`. */
const threadBase = (commit: string): ReviewThread => ({
  id: "PRRT",
  url: "https://github.com/acme/shop/pull/7#discussion_r2",
  path: "src/api/invoice.ts",
  side: "new",
  startLine: 1,
  endLine: 1,
  commit,
  resolved: false,
  outdated: false,
  comments: [{ author: "reviewer", body: "Rename it?", createdAt: "2026-11-02T10:00:00Z" }],
});

/** The candidates the edit prompt shows: id, title, kind, layer. */
function candidatesIn(prompt: string) {
  return [...prompt.matchAll(/^### (c\d+): (.*)\n(\w+), ([\w-]+) layer/gm)].map(([, id, title, kind, layer]) => ({
    id: id!,
    title: title!,
    kind: kind as EditOutput["questions"][number]["kind"],
    layer: layer as "big-picture" | "architecture" | "details",
  }));
}

/** An edit that keeps the listed candidates as they are, each its own decision. */
function keeping(request: ModelRequest, ids?: string[]): EditOutput {
  const all = candidatesIn(request.prompt);
  return {
    choices: [],
    warnings: [],
    questions: (ids ?? all.map((c) => c.id)).map((id, i) => {
      const candidate = all.find((c) => c.id === id);
      return {
        from: [id],
        kind: candidate?.kind ?? "risk",
        layer: candidate?.layer ?? "details",
        title: candidate?.title ?? id,
        context: "…",
        question: "?",
        options: options(["Fine", "Change"]),
        priority: 90 - i * 10,
      };
    }),
    mismatches: [],
    architectureExplanation: "",
  };
}

const NO_EDIT: EditOutput = {
  choices: [],
  warnings: [],
  questions: [],
  mismatches: [],
  architectureExplanation: "",
};

describe("the AI analyzer", () => {
  let repo: TestRepo;
  let pr: PullRequest;
  let threads: ReviewThread[];

  beforeEach(() => {
    threads = [];
    repo = new TestRepo();
    repo.git("remote", "add", "origin", "https://github.com/acme/shop.git");
    repo.write({
      "src/api/router.ts": "export const routes = [];\n",
      "src/api/auth.ts": "export function withAuth(handler) {\n  return handler;\n}\n",
      "src/util/format.ts": "export const money = (cents) => `${cents / 100}`;\n",
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    });
    const base = repo.commit("base");
    repo.git("checkout", "--quiet", "-b", "feat/invoices");
    repo.write({
      "src/api/router.ts": "import { invoice } from './invoice';\nexport const routes = [invoice];\n",
      "src/api/invoice.ts": "export function invoice(req) {\n  return render(req.params.id);\n}\n",
      "src/util/format.ts": "export const money = (cents) => `${(cents / 100).toFixed(2)}`;\n",
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\npackages: {}\n",
    });
    const head = repo.commit("Invoice route");
    pr = {
      owner: "acme",
      repo: "shop",
      number: 7,
      url: "https://github.com/acme/shop/pull/7",
      title: "Download invoices",
      body: "Adds the invoice route.",
      author: "a-colleague",
      isDraft: false,
      baseRef: "main",
      headRef: "feat/invoices",
      baseSha: base,
      headSha: head,
      labels: [],
      linkedIssues: [],
    };
  });
  afterEach(() => repo.remove());

  const github: GitHubSource = {
    pullRequest: async () => pr,
    pullRequestForBranch: async () => 7,
    checks: async (): Promise<Evidence[]> => [
      { id: "check-1", kind: "ci-check", title: "test", status: "pass", groupIds: [] },
    ],
    reviewThreads: async () => threads,
  };
  /** Every pass's answer the analyzer reported, for the last run. */
  let answers: PassAnswer[] = [];
  const run = (runtime: Runtime, maxCostUsd?: number) => {
    answers = [];
    return generate({
      cwd: repo.dir,
      github,
      stateDir: join(repo.dir, ".revonion"),
      languages: [],
      analyzer: aiAnalyzer({
        runtime,
        model: "test-model",
        ...(maxCostUsd ? { maxCostUsd } : {}),
        onPass: (answer) => answers.push(answer),
      }),
    });
  };

  const map = (hunks: Map<string, string[]>, patch: Partial<MapOutput> = {}): MapOutput => ({
    groups: [
      {
        key: "invoice-route",
        title: "Invoice route",
        summary: "A new route renders invoices.",
        hunkIds: [...(hunks.get("src/api/invoice.ts") ?? []), ...(hunks.get("src/api/router.ts") ?? [])],
        paths: [],
        triage: "needs-you",
        triageReason: "New endpoint.",
        dependsOn: ["money-format"],
        outline: [],
        section: "",
      },
      {
        key: "money-format",
        title: "Money with two decimals",
        summary: "Formats cents.",
        hunkIds: hunks.get("src/util/format.ts") ?? [],
        paths: [],
        triage: "routine",
        triageReason: "A formatting fix.",
        dependsOn: [],
        outline: [
          {
            kind: "function",
            name: "money",
            signature: "",
            change: "modified",
            anchor: { path: "src/util/format.ts", side: "new", startLine: 1, endLine: 1 },
          },
        ],
        section: "",
      },
    ],
    bigPicture: {
      explanation: "Invoices can be downloaded.",
      mismatches: [],
    },
    diagrams: [],
    scopeQuestions: [],
    ...patch,
  });

  it("builds a valid review from the passes, with every hunk in exactly one group", async () => {
    const { runtime, requests } = scripted({
      map: (hunks) => map(hunks),
      investigate: () =>
        emptyInvestigation({
          warnings: [
            {
              text: "No test calls the route without a session.",
              anchor: { path: "src/api/invoice.ts", side: "new", startLine: 2, endLine: 3 },
            },
          ],
          outline: [
            {
              kind: "function",
              name: "invoice",
              signature: "invoice(req)",
              change: "added",
              anchor: { path: "src/api/invoice.ts", side: "new", startLine: 1, endLine: 3 },
            },
          ],
          questions: [
            {
              kind: "risk",
              layer: "details",
              category: "auth",
              title: "Invoice route isn't behind withAuth",
              context: "Other routes wrap their handler in `withAuth`.",
              question: "Should the invoice route require a signed-in customer?",
              options: options(["Public on purpose", "Wrap it in withAuth"]),
              anchors: [{ path: "src/api/invoice.ts", side: "new", startLine: 1, endLine: 3 }],
              priority: 90,
              related: [],
              evidenceIds: [],
            },
          ],
        }),
      patterns: () => ({
        questions: [
          {
            groupKey: "invoice-route",
            kind: "atypical",
            layer: "details",
            category: "other",
            title: "Different auth helper",
            context: "Elsewhere auth goes through withAuth.",
            question: "Keep it?",
            options: options(["Keep", "Use withAuth"]),
            anchors: [{ path: "src/api/invoice.ts", side: "new", startLine: 2, endLine: 2 }],
            priority: 40,
            related: [{ path: "src/api/auth.ts", side: "new", startLine: 1, endLine: 3 }],
            evidenceIds: [],
          },
        ],
        warnings: [],
      }),
      edit: (request) => {
        const kept = keeping(request);
        kept.questions[0]!.options = [
          ...options(["Public on purpose", "Wrap it in withAuth", "Add a test without a session"]),
          {
            label: "Both changes",
            description: "",
            outcome: "change",
            stopsReview: false,
            // An unknown label is dropped.
            combines: ["Wrap it in withAuth", "Add a test without a session", "Something else"],
          },
        ];
        return {
          ...kept,
          architectureExplanation: "One new route.",
          warnings: [
            {
              from: ["w1"],
              text: "No test calls the route without a session.",
            },
          ],
        };
      },
    });
    const { bundle, warnings } = await run(runtime);

    expect(warnings).toEqual([]);
    expect(findReferenceProblems(bundle)).toEqual([]);
    // Every group is investigated, the routine one too; patterns and evidence once for the PR.
    const exploring: Pass[] = ["investigate", "patterns", "evidence"];
    expect(requests.map((r) => [r.pass, r.label])).toEqual([
      ["map", undefined],
      ["patterns", undefined],
      ["evidence", undefined],
      ["investigate", "Invoice route"],
      ["investigate", "Money with two decimals"],
      ["edit", undefined],
    ]);
    expect(requests.find((r) => r.label === "Money with two decimals")!.prompt).toContain(
      "First guess from the diff alone: routine, because: A formatting fix."
    );
    expect(requests.filter((r) => exploring.includes(r.pass as Pass)).every((r) => r.explore)).toBe(true);
    expect(requests.filter((r) => !exploring.includes(r.pass as Pass)).every((r) => !r.explore)).toBe(true);

    expect(bundle.groups.map((g) => [g.id, g.triage.level])).toEqual([
      ["g-invoice-route", "needs-you"],
      ["g-money-format", "routine"],
      ["g-proof-lockfile-only", "verified-harmless"],
    ]);
    expect(bundle.groups[0]!.dependsOn).toEqual(["g-money-format"]);
    expect(bundle.groups[0]!.outline[0]).toMatchObject({
      name: "invoice",
      anchor: { hunkId: expect.stringMatching(/^h-/) },
    });
    // Each pass's answer is reported as it arrives, investigations with their group.
    expect(answers.map((a) => [a.pass, a.label])).toEqual([
      ["map", undefined],
      ["patterns", undefined],
      ["evidence", undefined],
      ["investigate", "Invoice route"],
      ["investigate", "Money with two decimals"],
      ["edit", undefined],
    ]);
    // An investigation that gives no structure keeps the map's.
    expect(bundle.groups[1]!.outline.map((e) => e.name)).toEqual(["money"]);

    const [risk, atypical] = bundle.questions;
    expect(risk).toMatchObject({ kind: "risk", category: "auth", groupId: "g-invoice-route", priority: 90 });
    expect(risk!.options.map((o) => [o.id, o.outcome, o.combines])).toEqual([
      ["o1", "fine", []],
      ["o2", "change", []],
      ["o3", "change", []],
      ["o4", "change", ["o2", "o3"]],
    ]);
    expect(atypical).toMatchObject({
      kind: "atypical",
      typical: [{ path: "src/api/auth.ts", code: expect.stringContaining("withAuth") }],
    });

    // The edit pass writes the warnings; each keeps the lines of its candidate.
    expect(bundle.warnings).toEqual([
      {
        id: expect.stringMatching(/^w-/),
        groupId: "g-invoice-route",
        anchor: expect.objectContaining({ path: "src/api/invoice.ts", startLine: 2, endLine: 3 }),
        text: "No test calls the route without a session.",
      },
    ]);
    expect(requests.find((r) => r.pass === "edit")!.prompt).toContain(
      '- w1 (group "Invoice route", src/api/invoice.ts:2-3): No test calls'
    );
    expect(bundle.generator).toMatchObject({ model: "test-model", runtime: "scripted" });
    expect(bundle.generator.runs.map((r) => r.pass)).toEqual([
      "map",
      "patterns",
      "evidence",
      "investigate",
      "investigate",
      "edit",
    ]);
  });

  it("glances at a group the map judged trivial, and investigates it fully when the glance disagrees", async () => {
    const trivialMap = (hunks: Map<string, string[]>) => {
      const base = map(hunks);
      const money = { ...base.groups[1]!, triage: "trivial" as const, triageReason: "Only a comment." };
      return { ...base, groups: [base.groups[0]!, money] };
    };
    const confirmed = scripted({ map: trivialMap, investigate: () => emptyInvestigation(), edit: () => NO_EDIT });
    const { bundle } = await run(confirmed.runtime);
    expect(confirmed.requests.map((r) => [r.pass, r.label])).toEqual([
      ["map", undefined],
      ["patterns", undefined],
      ["evidence", undefined],
      ["investigate", "Invoice route"],
      ["glance", "Money with two decimals"],
      ["edit", undefined],
    ]);
    const glance = confirmed.requests.find((r) => r.pass === "glance")!;
    expect(glance.effort).toBe("low");
    expect(glance.system).toContain("check that one group of the pull request is really trivial");
    expect(bundle.groups[1]!.triage).toEqual({ level: "trivial", reason: "Only a comment." });

    // The glance finds that it changes behaviour: a full investigation judges it.
    const disagreed = scripted({
      map: trivialMap,
      investigate: () => emptyInvestigation(),
      glance: () => emptyInvestigation({ triage: "routine", triageReason: "Changes the rounding." }),
      investigateOthers: () => emptyInvestigation({ triage: "routine", triageReason: "Rounds cents differently." }),
      edit: () => NO_EDIT,
    });
    const again = await run(disagreed.runtime);
    expect(disagreed.requests.filter((r) => r.label === "Money with two decimals").map((r) => r.pass)).toEqual([
      "glance",
      "investigate",
    ]);
    expect(again.bundle.groups[1]!.triage).toEqual({ level: "routine", reason: "Rounds cents differently." });

    // The glance fails: not confirmed trivial, so walked as routine.
    const failed = scripted({
      map: trivialMap,
      investigate: () => emptyInvestigation(),
      glance: () => {
        throw new Error("no answer");
      },
      edit: () => NO_EDIT,
    });
    const unchecked = await run(failed.runtime);
    expect(unchecked.bundle.groups[1]!.triage.level).toBe("routine");

    // The glance disagrees, the investigation fails: the glance's judgement stands.
    const halfway = scripted({
      map: trivialMap,
      investigate: () => emptyInvestigation(),
      glance: () => emptyInvestigation({ triage: "routine", triageReason: "Changes the rounding." }),
      investigateOthers: () => {
        throw new Error("no answer");
      },
      edit: () => NO_EDIT,
    });
    const glanced = await run(halfway.runtime);
    expect(glanced.bundle.groups[1]!.triage).toEqual({ level: "routine", reason: "Changes the rounding." });
  });

  it("investigates a group several times when asked, and edits what all of them found", async () => {
    let investigation = 0;
    const question = (title: string) => ({
      kind: "risk" as const,
      layer: "details" as const,
      category: "auth" as const,
      title,
      context: "…",
      question: "?",
      options: options(["Fine", "Change"]),
      anchors: [],
      related: [],
      evidenceIds: [],
      priority: 50,
    });
    const { runtime, requests } = scripted({
      map: (hunks) => map(hunks),
      investigate: () => {
        investigation++;
        return emptyInvestigation({
          triageReason: investigation === 1 ? "First look." : "Second look.",
          questions: [question(investigation === 1 ? "Session check" : "Ownership check")],
        });
      },
      edit: (request) => keeping(request),
    });
    const { bundle } = await generate({
      cwd: repo.dir,
      github,
      stateDir: join(repo.dir, ".revonion"),
      languages: [],
      analyzer: aiAnalyzer({ runtime, model: "test-model", investigations: 2 }),
    });
    // Each of the two groups twice.
    expect(requests.filter((r) => r.pass === "investigate").map((r) => r.label)).toEqual([
      "Invoice route",
      "Money with two decimals",
      "Invoice route",
      "Money with two decimals",
    ]);
    const edit = requests.find((r) => r.pass === "edit")!.prompt;
    expect(edit).toContain("Session check");
    expect(edit).toContain("Ownership check");
    // The first investigation judges the group.
    expect(bundle.groups[0]!.triage).toEqual({ level: "needs-you", reason: "First look." });
  });

  it("looks across the PR for the patterns it sets and its evidence, each finding on its group", async () => {
    const evidenceQuestion = {
      groupKey: "",
      kind: "evidence" as const,
      layer: "architecture" as const,
      category: "other" as const,
      title: "Nothing renders an invoice",
      context: "No test or check calls the route.",
      question: "Is that enough to merge?",
      options: options(["Enough", "Add a route test"]),
      anchors: [],
      priority: 60,
      related: [],
      evidenceIds: ["check-1"],
    };
    const { runtime, requests } = scripted({
      map: (hunks) => map(hunks),
      investigate: () => emptyInvestigation(),
      evidence: () => ({
        questions: [evidenceQuestion],
        warnings: [
          {
            // No such group: the warning goes to the group with its file.
            groupKey: "made-up",
            text: "The test only checks that `money` returns a string. Assert the formatted value.",
            anchor: { path: "src/util/format.ts", side: "new", startLine: 1, endLine: 1 },
          },
        ],
      }),
      edit: (request) => ({ ...keeping(request), warnings: [{ from: ["w1"], text: "The test can't fail." }] }),
    });
    const { bundle } = await run(runtime);
    const patterns = requests.find((r) => r.pass === "patterns")!;
    expect(patterns.system).toContain("find what in this pull request sets a pattern");
    expect(requests.find((r) => r.pass === "evidence")!.system).toContain("read the evidence");
    // Both see every group with its key and diff.
    expect(patterns.prompt).toContain('### Group key "invoice-route": Invoice route');
    expect(patterns.prompt).toContain('### Group key "money-format": Money with two decimals');
    expect(patterns.prompt).toMatch(/#### hunk h-/);
    const edit = requests.find((r) => r.pass === "edit")!.prompt;
    expect(edit).toContain('evidence, architecture layer, group "(the PR as a whole)"');
    expect(edit).toContain('- w1 (group "Money with two decimals"');
    // The question about the PR as a whole belongs to no group.
    expect(bundle.questions.map((q) => [q.kind, q.groupId])).toEqual([["evidence", undefined]]);
    expect(bundle.warnings.map((w) => [w.groupId, w.text])).toEqual([["g-money-format", "The test can't fail."]]);
    // A warning alone doesn't make a routine group need the reviewer.
    expect(bundle.groups.find((g) => g.id === "g-money-format")!.triage.level).toBe("routine");

    // Evidence about two groups, merged into the one evidence decision: it's about the whole PR.
    const merged = scripted({
      map: (hunks) => map(hunks),
      investigate: () => emptyInvestigation(),
      evidence: () => ({
        questions: [
          { ...evidenceQuestion, groupKey: "invoice-route" },
          { ...evidenceQuestion, groupKey: "money-format", title: "Nothing formats a total" },
        ],
        warnings: [],
      }),
      edit: (request) => {
        const ids = candidatesIn(request.prompt).map((c) => c.id);
        const one = keeping(request, [ids[0]!]);
        return { ...one, questions: [{ ...one.questions[0]!, from: ids }] };
      },
    });
    const whole = await run(merged.runtime);
    expect(whole.bundle.questions.map((q) => [q.kind, q.groupId])).toEqual([["evidence", undefined]]);
    expect(whole.bundle.groups.find((g) => g.id === "g-money-format")!.triage.level).toBe("routine");
  });

  it("places hunks the map left out, ignores made-up ones, and gives each hunk one group", async () => {
    const { runtime } = scripted({
      map: (hunks) => {
        const base = map(hunks);
        const [invoiceHunk] = hunks.get("src/api/invoice.ts")!;
        return {
          ...base,
          groups: [
            { ...base.groups[0]!, hunkIds: [invoiceHunk!, "h-000000000000"] }, // router.ts left out, one made up
            { ...base.groups[1]!, hunkIds: [invoiceHunk!] }, // claimed twice; format.ts left out
          ],
        };
      },
      investigate: () => emptyInvestigation(),
      edit: () => NO_EDIT,
    });
    const { bundle } = await run(runtime);
    expect(findReferenceProblems(bundle)).toEqual([]);
    expect(bundle.groups.map((g) => [g.title, g.hunkIds.length])).toEqual([
      ["Invoice route", 1],
      ["Other changes", 2],
      ["Lockfiles", 1],
    ]);
  });

  it("ignores a hunk listed twice in one group", async () => {
    const { runtime } = scripted({
      map: (hunks) => {
        const base = map(hunks);
        const first = base.groups[0]!;
        return { ...base, groups: [{ ...first, hunkIds: [...first.hunkIds, ...first.hunkIds] }, base.groups[1]!] };
      },
      investigate: () => emptyInvestigation(),
      edit: () => NO_EDIT,
    });
    const { bundle } = await run(runtime);
    expect(findReferenceProblems(bundle)).toEqual([]);
    expect(bundle.groups[0]!.hunkIds).toHaveLength(2);
  });

  it("asks a merged decision as a risk when its atypical lead has no usual code to show", async () => {
    const candidate = <K extends "atypical" | "risk">(kind: K, title: string) => ({
      kind,
      layer: "details" as const,
      category: kind === "risk" ? ("security" as const) : ("other" as const),
      title,
      context: "…",
      question: "?",
      options: options(["Fine", "Change"]),
      anchors: [{ path: "src/api/invoice.ts", side: "new" as const, startLine: 1, endLine: 1 }],
      priority: 50,
      related: kind === "atypical" ? [{ path: "src/nowhere.ts", side: "new" as const, startLine: 1, endLine: 2 }] : [],
      evidenceIds: [],
    });
    const { runtime } = scripted({
      map: (hunks) => map(hunks),
      investigate: () => emptyInvestigation({ questions: [candidate("risk", "Unsafe")] }),
      patterns: () => ({
        questions: [{ ...candidate("atypical", "Unusual"), groupKey: "invoice-route" }],
        warnings: [],
      }),
      // One decision, of the atypical candidate's (c2) kind.
      edit: (request) => ({
        ...keeping(request),
        questions: [{ ...keeping(request).questions[1]!, from: ["c1", "c2"] }],
      }),
    });
    const { bundle, warnings } = await run(runtime);
    // Its category comes from the risk candidate.
    expect(bundle.questions.map((q) => [q.kind, q.kind === "risk" ? q.category : ""])).toEqual([["risk", "security"]]);
    expect(warnings).toEqual([]);
  });

  it("gives a merged decision the kind the edit pass chose, with what that kind shows", async () => {
    const question = <K extends "pattern" | "risk">(kind: K) => ({
      kind,
      layer: "architecture" as const,
      category: "other" as const,
      title: kind,
      context: "…",
      question: "?",
      options: options(["Fine", "Change"]),
      anchors: [{ path: "src/api/invoice.ts", side: "new" as const, startLine: 1, endLine: 1 }],
      priority: 50,
      related: kind === "pattern" ? [{ path: "src/api/auth.ts", side: "new" as const, startLine: 1, endLine: 3 }] : [],
      evidenceIds: [],
    });
    const { runtime } = scripted({
      map: (hunks) => map(hunks),
      investigate: () => emptyInvestigation({ questions: [question("risk")] }),
      // About the PR as a whole: the decision takes its group from the risk candidate.
      patterns: () => ({ questions: [{ ...question("pattern"), groupKey: "" }], warnings: [] }),
      edit: (request) => ({
        ...keeping(request),
        questions: [{ ...keeping(request).questions[0]!, from: ["c1", "c2"], kind: "pattern" }],
      }),
    });
    const { bundle } = await run(runtime);
    expect(bundle.questions).toHaveLength(1);
    expect(bundle.questions[0]).toMatchObject({
      kind: "pattern",
      groupId: "g-invoice-route",
      existing: [{ path: "src/api/auth.ts", code: expect.stringContaining("withAuth") }],
    });
  });

  it("drops questions about code that isn't there, and keeps what the edit pass keeps once", async () => {
    const question = (title: string, anchor: { startLine: number; endLine: number }) => ({
      kind: "risk" as const,
      layer: "details" as const,
      category: "other" as const,
      title,
      context: "…",
      question: "?",
      options: options(["Fine", "Change"]),
      anchors: [{ path: "src/api/invoice.ts", side: "new" as const, ...anchor }],
      priority: 50,
      related: [],
      evidenceIds: [],
    });
    const { runtime } = scripted({
      map: (hunks) => map(hunks),
      investigate: () =>
        emptyInvestigation({
          questions: [
            question("Real", { startLine: 1, endLine: 1 }),
            question("Made up", { startLine: 400, endLine: 410 }),
          ],
        }),
      edit: (request) => keeping(request, ["c1", "c2", "c1", "c99"]),
    });
    const { bundle, warnings } = await run(runtime);
    expect(bundle.questions.map((q) => q.title)).toEqual(["Real"]);
    expect(warnings).toEqual(["1 question(s) dropped: the code they pointed at wasn't there."]);
  });

  it("merges candidates about the same choice into one decision, with all their code", async () => {
    const candidate = (title: string, startLine: number) => ({
      kind: "risk" as const,
      layer: "details" as const,
      category: "external-api" as const,
      title,
      context: "…",
      question: "?",
      options: options(["Fine", "Change"]),
      anchors: [{ path: "src/api/invoice.ts", side: "new" as const, startLine, endLine: startLine }],
      priority: 40,
      related: [],
      evidenceIds: [],
    });
    const { runtime, requests } = scripted({
      map: (hunks) => ({
        ...map(hunks),
        bigPicture: {
          ...map(hunks).bigPicture,
          mismatches: [
            { kind: "unstated", text: "Comments move to the body.", groupKeys: ["invoice-route"] },
            { kind: "different", text: "Unrelated note.", groupKeys: ["invoice-route", "nowhere"] },
          ],
        },
      }),
      investigate: () =>
        emptyInvestigation({
          questions: [candidate("Body instead of inline", 1), candidate("Suggestions in the body", 2)],
        }),
      edit: () => ({
        ...NO_EDIT,
        questions: [
          {
            from: ["c1", "c2"],
            kind: "risk",
            layer: "architecture",
            title: "Where comments outside the diff go",
            context: "Inline is rejected; the body loses applyable suggestions.",
            question: "Body, or file-level comments?",
            options: options(["The body is fine", "Use file-level comments"]),
            priority: 70,
          },
        ],
        mismatches: ["m2"],
      }),
    });
    const { bundle } = await run(runtime);
    expect(bundle.questions).toHaveLength(1);
    expect(bundle.questions[0]).toMatchObject({
      kind: "risk",
      layer: "architecture",
      title: "Where comments outside the diff go",
      groupId: "g-invoice-route",
      anchors: [{ startLine: 1 }, { startLine: 2 }],
    });
    // Only the mismatch no decision covers stays, linked to the groups that exist.
    expect(bundle.layers.bigPicture.mismatches).toEqual([
      { kind: "different", text: "Unrelated note.", groupIds: ["g-invoice-route"] },
    ]);
    // The edit pass saw the mismatches and each candidate's options.
    const editPrompt = requests.find((r) => r.pass === "edit")!.prompt;
    expect(editPrompt).toContain("- m1 (unstated): Comments move to the body.");
    expect(editPrompt).toContain("Options: Fine (fine) / Change (change)");
  });

  it("turns questions too small for a decision into warnings, and drops warnings about code that isn't there", async () => {
    const question = (title: string, startLine: number) => ({
      kind: "risk" as const,
      layer: "details" as const,
      category: "other" as const,
      title,
      context: "…",
      question: "?",
      options: options(["Fine", "Change"]),
      anchors: [{ path: "src/api/invoice.ts", side: "new" as const, startLine, endLine: startLine }],
      priority: 10,
      related: [],
      evidenceIds: [],
    });
    const { runtime } = scripted({
      map: (hunks) => map(hunks),
      investigate: () =>
        emptyInvestigation({
          questions: [question("Drag ends on pointerup only", 2)],
          warnings: [
            {
              text: "Made up.",
              anchor: { path: "src/api/invoice.ts", side: "new", startLine: 900, endLine: 901 },
            },
            {
              // In a file of another group: it wouldn't show in this group's code.
              text: "Elsewhere.",
              anchor: { path: "src/util/format.ts", side: "new", startLine: 1, endLine: 1 },
            },
          ],
        }),
      edit: (request) => ({
        ...NO_EDIT,
        warnings: [
          ...candidatesIn(request.prompt).map((c) => ({ from: [c.id], text: `${c.title}.` })),
          { from: ["w1"], text: "Made up." },
          { from: ["w2"], text: "Elsewhere." },
          ...Array.from({ length: 6 }, (_, i) => ({
            from: [candidatesIn(request.prompt)[0]!.id],
            text: `More ${i}.`,
          })),
        ],
      }),
    });
    const { bundle } = await run(runtime);
    expect(bundle.questions).toEqual([]);
    // At most five per group, the first ones.
    expect(bundle.warnings.map((w) => [w.text, w.anchor.startLine])).toEqual([
      ["Drag ends on pointerup only.", 2],
      ["More 0.", 2],
      ["More 1.", 2],
      ["More 2.", 2],
      ["More 3.", 2],
    ]);
  });

  it("keeps going when a pass fails: an uninvestigated group stays flagged, an unedited review keeps every question", async () => {
    const { runtime } = scripted({
      map: (hunks) => ({
        ...map(hunks),
        scopeQuestions: [
          {
            title: "Unrelated formatter change",
            context: "…",
            question: "Belongs here?",
            options: options(["Yes", "Split it out"]),
            anchors: [],
            priority: 30,
          },
        ],
      }),
    });
    const { bundle, warnings } = await run(runtime);
    expect(bundle.groups[0]!.triage).toEqual({ level: "needs-you", reason: "New endpoint." });
    expect(bundle.questions.map((q) => [q.kind, q.layer])).toEqual([["scope", "big-picture"]]);
    expect(warnings).toEqual([
      'Couldn\'t look at "Invoice route": no answer for investigate',
      "Couldn't edit the questions, so all of them are kept: no answer for edit",
    ]);
    // Failed runs still count towards the cost.
    expect(bundle.generator.runs.map((r) => r.pass)).toEqual([
      "map",
      "patterns",
      "evidence",
      "investigate",
      "investigate",
      "edit",
    ]);
  });

  it("rewrites the texts that break the writing style, and writes the rules into every pass", async () => {
    const long =
      "This explanation goes on and on with one clause after another, and then it adds yet another thought, so that nobody can follow it to the end.";
    const { runtime, requests } = scripted({
      map: (hunks) => map(hunks, { bigPicture: { ...map(hunks).bigPicture, explanation: long } }),
      investigate: () => emptyInvestigation(),
      edit: (request) => keeping(request),
      polish: (request) => {
        const id = /^## (t\d+)$/m.exec(request.prompt)![1]!;
        return { texts: [{ id, text: "Invoices can be downloaded. Only the owner can download one." }] };
      },
    });
    const { bundle } = await run(runtime);
    expect(bundle.layers.bigPicture.explanation).toBe("Invoices can be downloaded. Only the owner can download one.");
    expect(bundle.generator.style).toBe("ste");
    const polish = requests.find((r) => r.pass === "polish")!;
    expect(polish.prompt).toContain("words (at most 25)");
    expect(requests.every((r) => r.system.includes("Simplified Technical English"))).toBe(true);
  });

  it("falls back to sorting without AI when the map fails", async () => {
    const { runtime } = scripted({ map: () => ({ nonsense: true }) as never });
    const { bundle, warnings } = await run(runtime);
    expect(warnings[0]).toMatch(/^The AI analysis failed, so this review is sorted without it/);
    expect(bundle.groups.some((g) => g.triage.reason.startsWith("Not analysed"))).toBe(true);
    expect(bundle.generator.runs).toHaveLength(1);
  });

  it("fails instead when it mustn't fall back", async () => {
    const { runtime } = scripted({ map: () => ({ nonsense: true }) as never });
    await expect(
      generate({
        cwd: repo.dir,
        github,
        stateDir: join(repo.dir, ".revonion"),
        languages: [],
        analyzer: aiAnalyzer({ runtime, model: "test-model", fallBack: false }),
      })
    ).rejects.toThrow();
  });

  it("keeps part of the cost limit for the edit pass and hands each run what's left", async () => {
    const script = {
      map: (hunks: Map<string, string[]>) => map(hunks),
      investigate: () => emptyInvestigation(),
      edit: () => NO_EDIT,
    };
    const roomy = scripted(script, 0.1);
    expect((await run(roomy.runtime, 1)).warnings).toEqual([]);
    // 15% of $1 stays for the edit pass until it's the edit pass's turn; the passes across the PR
    // and the two investigations share what's left after the map ($0.75) by their size: 2.5 shares
    // for a pass across the PR, 1 for an investigation, of 7, and each may take half as much again
    // ($0.40 and $0.16).
    expect(roomy.requests.map((r) => [r.pass, r.maxBudgetUsd])).toEqual([
      ["map", 0.85],
      ["patterns", 0.4],
      ["evidence", 0.4],
      ["investigate", 0.16],
      ["investigate", 0.16],
      ["edit", 0.47],
    ]);

    const tight = scripted(script, 0.2);
    const { warnings } = await run(tight.runtime, 0.5);
    expect(tight.requests.map((r) => r.pass)).toEqual(["map", "patterns", "evidence", "investigate", "investigate"]);
    expect(warnings).toContain(
      "Couldn't edit the questions, so all of them are kept: the cost limit of $0.50 is reached"
    );
  });

  it("counts a run that ended without a cost (a timeout) with its whole budget", async () => {
    const { runtime, requests } = scripted({ map: (hunks) => map(hunks), edit: () => NO_EDIT }, 0.1);
    const timingOut: Runtime = {
      name: "scripted",
      defaultModel: "test-default",
      run: (request, cwd) =>
        request.pass === "investigate" ? Promise.reject(new ModelError("took too long")) : runtime.run(request, cwd),
    };
    await run(timingOut, 1);
    // map $0.10 and the patterns and evidence passes $0.10 each reported; the two investigations'
    // $0.16 budgets count as spent, so the edit pass gets $1 − $0.62 − the polish pass's 3%.
    expect(requests.map((r) => [r.pass, r.maxBudgetUsd])).toEqual([
      ["map", 0.85],
      ["patterns", 0.4],
      ["evidence", 0.4],
      ["edit", 0.35],
    ]);
  });

  it("keeps diagram nodes and links that hold together and links nodes to groups", async () => {
    const { runtime } = scripted({
      map: (hunks) => ({
        ...map(hunks),
        diagrams: [
          {
            kind: "flow",
            title: "Download",
            caption: "",
            direction: "LR",
            nodes: [
              { id: "ui", label: "Order page", groupKey: "", shape: "actor", change: "unchanged" },
              { id: "route", label: "Invoice route", groupKey: "invoice-route", shape: "box", change: "added" },
              { id: "x", label: "Unknown group", groupKey: "nope", shape: "box", change: "added" },
            ],
            links: [
              { from: "ui", to: "route", label: "GET", style: "call", change: "added" },
              { from: "route", to: "ghost", label: "", style: "call", change: "added" },
            ],
          },
          {
            kind: "sequence",
            title: "Too small",
            caption: "",
            direction: "LR",
            nodes: [{ id: "a", label: "A", groupKey: "", shape: "box", change: "unchanged" }],
            links: [],
          },
        ],
      }),
      investigate: () => emptyInvestigation(),
      edit: () => NO_EDIT,
    });
    const { bundle } = await run(runtime);
    const visuals = bundle.layers.bigPicture.visuals;
    expect(visuals).toHaveLength(1);
    expect(visuals[0]).toMatchObject({
      kind: "flow-diagram",
      nodes: [{ id: "ui" }, { id: "route", groupId: "g-invoice-route" }, { id: "x" }],
      edges: [{ from: "ui", to: "route", label: "GET" }],
    });
    expect(findReferenceProblems(bundle)).toEqual([]);
  });

  describe("in a later round", () => {
    const invoiceQuestion = emptyInvestigation({
      questions: [
        {
          kind: "risk",
          layer: "details",
          category: "auth",
          title: "Invoice route isn't behind withAuth",
          context: "Other routes wrap their handler in `withAuth`.",
          question: "Should the invoice route require a signed-in customer?",
          options: options(["Public on purpose", "Wrap it in withAuth"]),
          anchors: [{ path: "src/api/invoice.ts", side: "new", startLine: 1, endLine: 3 }],
          priority: 90,
          related: [],
          evidenceIds: [],
        },
      ],
    });
    const roundOne = () =>
      scripted({ map: (hunks) => map(hunks), investigate: () => invoiceQuestion, edit: (request) => keeping(request) });

    /** Commits a change and makes it the PR's head. */
    const push = (files: Record<string, string>, message: string) => {
      repo.write(files);
      pr = { ...pr, headSha: repo.commit(message) };
    };

    /** The reviewer's answers to a round, saved where the app keeps them. */
    const answer = (round: number, questionId: string, optionId: string, dismissed: string[] = []) =>
      writeFileSync(
        join(repo.dir, ".revonion", "acme", "shop", "7", `round-${round}.answers.json`),
        JSON.stringify({
          schemaVersion: SCHEMA_VERSION,
          pr: { owner: "acme", repo: "shop", number: 7 },
          round,
          headSha: pr.headSha,
          answers: [{ questionId, optionId, answeredAt: "2026-11-04T10:00:00.000Z" }],
          warnings: dismissed.map((warningId) => ({ warningId, state: "dismissed", at: "2026-11-04T10:00:00.000Z" })),
        })
      );
    const simplerMoney = { "src/util/format.ts": "export const money = (cents) => (cents / 100).toFixed(2);\n" };

    it("keeps the groups whose code didn't change and analyses only the rest", async () => {
      const first = await run(roundOne().runtime);
      const [asked] = first.bundle.questions;
      answer(1, asked!.id, "o2");

      push({ "src/util/format.ts": "export const money = (cents) => (cents / 100).toFixed(2);\n" }, "Simpler money");
      const { runtime, requests } = scripted({
        map: (hunks) => {
          // Only the changed file is grouped again.
          expect([...hunks.keys()]).toEqual(["src/util/format.ts"]);
          // Analysed anew under another key, so the kept group's link to it is gone.
          return map(hunks, { groups: [{ ...map(hunks).groups[1]!, key: "formatting" }] });
        },
        edit: (request) => {
          expect(request.prompt).toContain("Decisions the reviewer made in earlier rounds");
          expect(request.prompt).toContain("Wrap it in withAuth");
          return keeping(request);
        },
      });
      const { bundle } = await run(runtime);

      // Only the group analysed anew is investigated; patterns and evidence are looked at across the PR.
      expect(requests.map((r) => [r.pass, r.label])).toEqual([
        ["map", undefined],
        ["patterns", undefined],
        ["evidence", undefined],
        ["investigate", "Money with two decimals"],
        ["edit", undefined],
      ]);
      expect(requests[0]!.prompt).toContain('key "g-invoice-route": Invoice route');
      expect(bundle.round).toMatchObject({ number: 2, previous: { number: 1 } });
      expect(bundle.groups.map((g) => [g.id, g.sinceLastRound, g.dependsOn])).toEqual([
        ["g-formatting", "changed", []],
        ["g-invoice-route", "unchanged", []],
        ["g-proof-lockfile-only", undefined, []],
      ]);
      // Answered last round, on code that didn't change: not asked again.
      expect(bundle.questions).toEqual([]);
      expect(findReferenceProblems(bundle)).toEqual([]);
    });

    it("asks a decision of an unchanged group again while it's unanswered", async () => {
      await run(roundOne().runtime);
      push({ "src/util/format.ts": "export const money = (cents) => (cents / 100).toFixed(2);\n" }, "Simpler money");
      const { runtime } = scripted({
        map: (hunks) => map(hunks, { groups: map(hunks).groups.slice(1) }),
        edit: (request) => keeping(request),
      });
      const { bundle } = await run(runtime);
      expect(bundle.questions.map((q) => [q.title, q.groupId])).toEqual([
        ["Invoice route isn't behind withAuth", "g-invoice-route"],
      ]);
    });

    it("asks the model nothing when no code changed, but checks earlier feedback against the code", async () => {
      const first = await run(roundOne().runtime);
      repo.git("commit", "--quiet", "--allow-empty", "-m", "Nothing");
      pr = { ...pr, headSha: repo.git("rev-parse", "HEAD").trim() };
      threads = [
        {
          id: "PRRT_1",
          url: "https://github.com/acme/shop/pull/7#discussion_r1",
          path: "src/api/invoice.ts",
          side: "new",
          startLine: 2,
          endLine: 2,
          commit: first.bundle.pr.headSha,
          resolved: false,
          outdated: false,
          comments: [
            { author: "reviewer", body: "Check the order belongs to the caller.", createdAt: "2026-11-03T10:00:00Z" },
            { author: "a-colleague", body: "Done.", createdAt: "2026-11-03T11:00:00Z" },
          ],
        },
        // Resolved, or on the reviewed commit: nothing to check.
        { ...threadBase(first.bundle.pr.headSha), id: "PRRT_2", resolved: true },
        { ...threadBase(pr.headSha), id: "PRRT_3" },
      ];
      const { runtime, requests } = scripted({
        feedback: (request) => {
          expect(request.prompt).toContain("### t1: src/api/invoice.ts, lines 2-2 on commit");
          expect(request.prompt).toContain("Done.");
          expect(request.prompt).toContain("The file didn't change since.");
          return {
            checks: [
              {
                thread: "t1",
                verdict: "not-addressed",
                title: "Ownership check",
                explanation: "`invoice` still renders any id.",
                askAgain: "Check that the order belongs to the caller, as asked",
                anchors: [{ path: "src/api/invoice.ts", side: "new", startLine: 2, endLine: 2 }],
              },
            ],
          };
        },
      });
      const { bundle } = await run(runtime);

      expect(requests.map((r) => r.pass)).toEqual(["feedback"]);
      expect(bundle.groups.map((g) => g.sinceLastRound)).toEqual(["unchanged", "unchanged", undefined]);
      expect(bundle.layers.bigPicture.explanation).toBe(first.bundle.layers.bigPicture.explanation);
      const [check] = bundle.feedbackChecks;
      expect(check).toMatchObject({
        verdict: "not-addressed",
        thread: { author: "reviewer", before: { code: "  return render(req.params.id);", startLine: 2 } },
        anchors: [{ path: "src/api/invoice.ts", startLine: 2, endLine: 2 }],
      });
      const feedback = bundle.questions.find((q) => q.kind === "feedback");
      expect(feedback).toMatchObject({
        feedbackCheckId: check!.id,
        groupId: "g-invoice-route",
        options: [
          { outcome: "fine" },
          { label: "Check that the order belongs to the caller, as asked", outcome: "change" },
        ],
      });
      expect(findReferenceProblems(bundle)).toEqual([]);
    });

    it("keeps nothing of a round sorted without AI, and labels nothing when the same commit is generated again", async () => {
      await generate({ cwd: repo.dir, github, stateDir: join(repo.dir, ".revonion"), languages: [] });
      push(simplerMoney, "Simpler money");
      const later = roundOne();
      const { bundle } = await run(later.runtime);
      expect(later.requests.map((r) => r.pass)).toEqual([
        "map",
        "patterns",
        "evidence",
        "investigate",
        "investigate",
        "edit",
      ]);
      expect(bundle.groups.map((g) => g.sinceLastRound)).toEqual(["changed", "changed", undefined]);

      const again = await run(roundOne().runtime);
      expect(again.bundle.round.number).toBe(2);
      expect(again.bundle.groups.map((g) => g.sinceLastRound)).toEqual([undefined, undefined, undefined]);
    });

    it("maps again when a group of the last round is gone, though nothing else changed", async () => {
      await run(roundOne().runtime);
      // The money change is taken back: its group is gone, the invoice route is kept.
      push({ "src/util/format.ts": "export const money = (cents) => `${cents / 100}`;\n" }, "Revert money");
      const { runtime, requests } = scripted({ map: (hunks) => map(hunks, { groups: [] }), edit: () => NO_EDIT });
      const { bundle } = await run(runtime);
      expect(requests.map((r) => r.pass)).toEqual(["map", "edit"]);
      expect(bundle.groups.map((g) => g.id)).toEqual(["g-invoice-route", "g-proof-lockfile-only"]);
      expect(findReferenceProblems(bundle)).toEqual([]);
    });

    it("leaves out kept warnings the reviewer dismissed", async () => {
      const first = await run(
        scripted({
          map: (hunks) => map(hunks),
          investigate: () =>
            emptyInvestigation({
              warnings: [
                {
                  text: "No test calls the route without a session.",
                  anchor: { path: "src/api/invoice.ts", side: "new", startLine: 2, endLine: 3 },
                },
              ],
            }),
          edit: (request) => ({
            ...keeping(request),
            warnings: [{ from: ["w1"], text: "No test calls the route without a session." }],
          }),
        }).runtime
      );
      const [warning] = first.bundle.warnings;
      answer(1, "none", "o1", [warning!.id]);
      push(simplerMoney, "Simpler money");
      const { runtime } = scripted({
        map: (hunks) => map(hunks, { groups: map(hunks).groups.slice(1) }),
        edit: (request) => keeping(request),
      });
      expect((await run(runtime)).bundle.warnings).toEqual([]);
    });

    it("doesn't ask again about feedback the reviewer accepted", async () => {
      const first = await run(roundOne().runtime);
      threads = [{ ...threadBase(first.bundle.pr.headSha), startLine: 2, endLine: 2 }];
      const feedback = () => ({
        checks: [
          {
            thread: "t1",
            verdict: "partially-addressed" as const,
            title: "Rename",
            explanation: "Half done.",
            askAgain: "Rename it everywhere",
            anchors: [],
          },
        ],
      });
      repo.git("commit", "--quiet", "--allow-empty", "-m", "Nothing");
      pr = { ...pr, headSha: repo.git("rev-parse", "HEAD").trim() };
      const second = await run(scripted({ feedback }).runtime);
      const asked = second.bundle.questions.find((q) => q.kind === "feedback")!;
      answer(2, asked.id, "accept");

      repo.git("commit", "--quiet", "--allow-empty", "-m", "Still nothing");
      pr = { ...pr, headSha: repo.git("rev-parse", "HEAD").trim() };
      const third = await run(scripted({ feedback }).runtime);
      expect(third.bundle.feedbackChecks).toHaveLength(1);
      expect(third.bundle.questions.filter((q) => q.kind === "feedback")).toEqual([]);
    });
  });
});

describe("sections of groups", () => {
  const group = (n: number, section?: string, level: "routine" | "verified-harmless" = "routine"): Group => ({
    id: `g${n}`,
    title: `Group ${n}`,
    summary: "…",
    order: n,
    triage: level === "routine" ? { level, reason: "…" } : { level, proof: "docs-only", reason: "…" },
    hunkIds: [],
    paths: [],
    outline: [],
    dependsOn: [],
    contentHash: "x",
    ...(section !== undefined ? { section } : {}),
  });
  const sections = (groups: Group[]) => sectioned(groups).map((g) => [g.id, g.section]);

  it("are dropped below six groups to go through", () => {
    const groups = [...Array.from({ length: 5 }, (_, i) => group(i, "A")), group(5, "B", "verified-harmless")];
    expect(sectioned(groups).every((g) => g.section === undefined)).toBe(true);
  });

  it("are runs of consecutive groups: untitled groups and runs of one join their neighbour", () => {
    const titles = ["", "Spec", "Spec", "Login", "Spec", "Spec", "", "Release", "Release", "Release"];
    expect(sections([...titles.map((t, i) => group(i, t)), group(10, "Docs", "verified-harmless")])).toEqual([
      ["g0", "Spec"],
      ["g1", "Spec"],
      ["g2", "Spec"],
      ["g3", "Spec"],
      ["g4", "Spec"],
      ["g5", "Spec"],
      ["g6", "Spec"],
      ["g7", "Release"],
      ["g8", "Release"],
      ["g9", "Release"],
      // Proven-harmless groups come last, without a section.
      ["g10", undefined],
    ]);
  });

  it("are dropped when one section would hold everything", () => {
    expect(sectioned(Array.from({ length: 12 }, (_, i) => group(i, "All"))).every((g) => !g.section)).toBe(true);
    // A single group between two runs of the same section joins them: one section again.
    const split = Array.from({ length: 11 }, (_, i) => group(i, i === 5 ? "B" : "A"));
    expect(sectioned(split).every((g) => !g.section)).toBe(true);
  });
});

describe("needingYou", () => {
  const routine = (id: string): Group => ({
    id,
    title: id,
    summary: "…",
    order: 0,
    triage: { level: "routine", reason: "A formatting fix." },
    hunkIds: [],
    paths: [],
    outline: [],
    dependsOn: [],
    contentHash: "x",
  });
  const question = (id: string, groupId: string, layer: Question["layer"]) =>
    ({ id, groupId, layer }) as unknown as Question;

  it("makes a routine group with a decision of its own need the reviewer; big-picture decisions don't count", () => {
    const groups = needingYou(
      [routine("g-a"), routine("g-b")],
      [question("q1", "g-a", "details"), question("q2", "g-b", "big-picture")]
    );
    expect(groups.map((g) => [g.id, g.triage.level])).toEqual([
      ["g-a", "needs-you"],
      ["g-b", "routine"],
    ]);
    expect(groups[0]!.triage.reason).toBe("A decision about it follows.");
  });
});
