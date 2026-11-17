import { parseBundle, type ReviewBundle } from "@revonion/schema";
import { demoBundle } from "@revonion/ui/demo";
import { describe, expect, it } from "vitest";
import type { GitHubSource } from "@revonion/engine";
import { candidatesOf, findingsOf, type Finding } from "../src/findings.ts";
import { normalize, type Matching } from "../src/match.ts";
import { evaluate, groupingAgreement } from "../src/metrics.ts";
import { reportMarkdown, summaryMarkdown } from "../src/report.ts";
import { pinnedSource } from "../src/run.ts";
import { readingStats } from "../src/stats.ts";

function demo(): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

describe("findings", () => {
  it("are a review's decisions, warnings and mismatches, with ids unique per run", () => {
    const b = demo();
    const findings = findingsOf(b, 2);
    expect(findings.filter((f) => f.kind === "decision")).toHaveLength(b.questions.length);
    expect(findings.filter((f) => f.kind === "warning")).toHaveLength(b.warnings.length);
    expect(findings.filter((f) => f.kind === "mismatch")).toHaveLength(b.layers.bigPicture.mismatches.length);
    expect(findings[0]!.id).toBe("r2.d1");
    expect(new Set(findings.map((f) => f.id)).size).toBe(findings.length);
    expect(findings.find((f) => f.kind === "warning")!.places[0]).toMatch(/^src\/.+:\d+/);
  });
});

const finding = (id: string, run: number, kind: Finding["kind"] = "decision"): Finding => ({
  id,
  run,
  kind,
  title: id,
  text: id,
  places: [],
});

describe("matching", () => {
  it("drops unknown ids, keeps a finding in its first issue, and gives left-out findings their own", () => {
    const findings = [finding("r1.d1", 1), finding("r2.d1", 2), finding("r2.w1", 2, "warning")];
    const result = normalize(
      {
        issues: [
          { name: "Auth", weight: "high", findings: ["r1.d1", "r2.d1", "r9.x1"] },
          { name: "Again", weight: "low", findings: ["r2.d1"] },
        ],
        expected: [{ id: "e1", findings: ["r1.d1", "nope"] }],
      },
      findings,
      [
        { id: "e1", text: "auth" },
        { id: "e2", text: "missing" },
      ]
    );
    expect(result.issues).toEqual([
      { name: "Auth", weight: "high", findings: ["r1.d1", "r2.d1"] },
      { name: "r2.w1", weight: "medium", findings: ["r2.w1"] },
    ]);
    expect(result.expected).toEqual([
      { id: "e1", findings: ["r1.d1"] },
      { id: "e2", findings: [] },
    ]);
  });
});

describe("the evaluation", () => {
  const b = demo();
  const runs = [1, 2, 3].map((run) => ({ run, bundle: b, durationMs: 60_000 }));
  const findings = [
    finding("r1.d1", 1),
    finding("r2.d1", 2),
    finding("r3.w1", 3, "warning"),
    finding("r1.w1", 1, "warning"),
  ];
  const matching: Matching = {
    issues: [
      { name: "Shared", weight: "high", findings: ["r1.d1", "r2.d1", "r3.w1"] },
      { name: "Once", weight: "low", findings: ["r1.w1"] },
    ],
    expected: [{ id: "e1", findings: ["r2.d1"] }],
  };
  const e = evaluate(runs, findings, matching, [{ id: "e1", text: "the shared one" }]);

  it("counts how many runs raise each issue, and how", () => {
    expect(e.issues.map((i) => [i.name, i.runs])).toEqual([
      ["Shared", 3],
      ["Once", 1],
    ]);
    expect(e.issues[0]!.perRun).toEqual([["decision"], ["decision"], ["warning"]]);
    expect(e.byRuns).toEqual([1, 0, 1]);
    expect(e.byWeight.high).toEqual({ issues: 1, inEveryRun: 1 });
    // Run 3 raised the shared issue as a warning, the others as a decision.
    expect(e.sameForm).toBe(0);
  });

  it("measures agreement between runs and recall of what reviewers raised", () => {
    // Runs 1–2 share 1 of 2 issues, 1–3 1 of 2, 2–3 1 of 1.
    expect(e.agreement).toBeCloseTo((0.5 + 0.5 + 1) / 3);
    expect(e.recall).toEqual([0, 1, 0]);
    expect(e.groupingAgreement).toBe(1);
    expect(reportMarkdown("Demo", e)).toContain("| Shared | high | D | D | W |");
    expect(summaryMarkdown([{ name: "before", evaluation: e }])).toContain("| before | 3 | 67% | 1/1 | 1/2 |");
  });
});

describe("grouping agreement", () => {
  it("is 1 for the same grouping and drops as runs put hunks together differently", () => {
    const b = demo();
    expect(groupingAgreement(b, b)).toBe(1);
    // Everything that needs judging in one group: pairs that were apart now are together.
    const reviewed = b.groups.filter((g) => g.triage.level !== "verified-harmless");
    const merged: ReviewBundle = {
      ...b,
      groups: [
        { ...reviewed[0]!, hunkIds: reviewed.flatMap((g) => g.hunkIds) },
        ...b.groups.filter((g) => g.triage.level === "verified-harmless"),
      ],
    };
    expect(groupingAgreement(b, merged)).toBeLessThan(1);
  });
});

describe("a pinned PR", () => {
  it("has the evaluated commit as its head and none of its conversations", async () => {
    const pr = demo().pr;
    const github: GitHubSource = {
      pullRequest: async () => pr,
      pullRequestForBranch: async () => null,
      checks: async () => [],
      reviewThreads: async () => {
        throw new Error("not to be read");
      },
    };
    const pinned = pinnedSource(github, "abc1234");
    expect((await pinned.pullRequest("acme", "shop", 482)).headSha).toBe("abc1234");
    expect(await pinned.reviewThreads!("acme", "shop", 482)).toEqual([]);
  });
});

describe("reading stats", () => {
  it("count the words along the review's path, with a code page for groups that need you", () => {
    const s = readingStats(demo());
    expect(s.words).toBeGreaterThan(100);
    expect(s.minutes).toBeCloseTo(s.words / 230);
    expect(s.pages.map((p) => p.name)).toContain("  Code");
    expect(s.pages[0]!.name).toBe("Big picture");
  });
});

describe("candidates", () => {
  it("are what the map, the investigations and the bug hunts proposed", () => {
    const anchor = { path: "src/a.ts", side: "new", startLine: 3, endLine: 4 };
    const candidates = candidatesOf(
      [
        { pass: "map", output: { scopeQuestions: [{ title: "Scope", question: "Why?", context: "…", anchors: [] }] } },
        {
          pass: "investigate",
          label: "G",
          output: { questions: [{ title: "Risk", question: "Safe?", context: "…", anchors: [anchor] }], warnings: [] },
        },
        { pass: "hunt", label: "G", output: { warnings: [{ text: "Off by one in the loop.", anchor }] } },
        { pass: "edit", output: { questions: [{ title: "Not a proposal" }] } },
      ],
      2
    );
    expect(candidates.map((c) => [c.id, c.kind, c.title, c.places])).toEqual([
      ["r2.c1", "candidate", "Scope", []],
      ["r2.c2", "candidate", "Risk", ["src/a.ts:3-4"]],
      ["r2.c3", "candidate", "Off by one in the loop.", ["src/a.ts:3-4"]],
    ]);
  });

  it("show what a review dropped, and how each version of a pool does on the issues runs agree on", () => {
    const b = demo();
    const runs = [
      { run: 1, bundle: b, durationMs: 0, label: "before" },
      { run: 2, bundle: b, durationMs: 0, label: "before" },
      { run: 3, bundle: b, durationMs: 0, label: "after" },
      { run: 4, bundle: b, durationMs: 0, label: "after" },
    ];
    const findings = [
      finding("r1.c1", 1, "candidate"),
      finding("r2.d1", 2),
      finding("r3.d1", 3),
      finding("r4.d1", 4),
      finding("r4.w1", 4, "warning"),
    ];
    const matching: Matching = {
      issues: [
        // Found by every run; run 1 proposed it, but its review dropped it.
        { name: "Auth", weight: "high", findings: ["r1.c1", "r2.d1", "r3.d1", "r4.d1"] },
        { name: "Once", weight: "low", findings: ["r4.w1"] },
      ],
      expected: [{ id: "e1", findings: ["r1.c1"] }],
    };
    const e = evaluate(runs, findings, matching, [{ id: "e1", text: "auth" }]);
    expect(e.issues[0]).toMatchObject({ name: "Auth", runs: 3, found: 4, proposed: [true, false, false, false] });
    expect(e.dropped).toEqual({ occurrences: 1, issues: 1, high: 1 });
    // A proposal the review dropped doesn't count as found.
    expect(e.recall).toEqual([0, 0, 0, 0]);
    expect(e.agreed).toBe(1);
    expect(e.byLabel.map((l) => [l.label, l.agreedRaised, l.agreedFound])).toEqual([
      ["before", 0.5, 1],
      ["after", 1, 1],
    ]);
    const report = reportMarkdown("Pool", e);
    expect(report).toContain("| Auth | high | c | D | D | D |");
    expect(report).toContain("| before | 2 | 50% | 100% | 50% | $0.00 |");
  });
});
