import { POINTS, type FindingKind, type Point } from "./findings.ts";
import type { Evaluation, LabelRow } from "./metrics.ts";

// The evaluation as Markdown: the summary first, the reviewer's part (per version, when several
// are compared), then each run's numbers, every issue with the runs that raised it, and the
// expected findings.

/** A share in percent; "–" where there was nothing to measure (one run, no agreed issues). */
const pct = (share: number | null) => (share === null ? "–" : `${Math.round(share * 100)}%`);
const POINT_NAMES: Record<Point, string> = {
  scope: "Whether to build it",
  risk: "Risky code",
  pattern: "Patterns",
  evidence: "Evidence",
};

/** The reviewer's part as table rows: one per version, or one for all runs. */
function reviewerPart(e: Evaluation): string[] {
  type Row = Pick<
    LabelRow,
    "label" | "runs" | "coverage" | "triageAgreement" | "decisionAgreement" | "attention" | "recallInFocus"
  >;
  const rows: Row[] =
    e.byLabel.length > 1
      ? e.byLabel
      : [
          {
            label: "all runs",
            runs: e.runs.length,
            coverage: e.coverage,
            triageAgreement: e.triageAgreement,
            decisionAgreement: e.decisionAgreement,
            attention: e.runs.reduce((s, r) => s + r.attention, 0) / Math.max(1, e.runs.length),
            recallInFocus:
              e.expected.length > 0
                ? e.recallInFocus.reduce((s, r) => s + r, 0) / Math.max(1, e.recallInFocus.length)
                : null,
          },
        ];
  const withExpected = e.expected.length > 0;
  return [
    "## The reviewer's part",
    "",
    "Per point a human is needed for, the share of runs with a decision about it (as the review labels its decisions). Same triage: hunks two runs give the same level (needs you, routine, trivial). Same decisions: the overlap of the issues two runs raise as decisions. Changed lines needing you: the share of the code to go through that is in groups needing the reviewer.",
    "",
    `| Version | Runs | ${POINTS.map((p) => POINT_NAMES[p]).join(" | ")} | Same triage | Same decisions | Changed lines needing you |${withExpected ? " Expected findings led to |" : ""}`,
    `|---|---|${POINTS.map(() => "---").join("|")}|---|---|---|${withExpected ? "---|" : ""}`,
    ...rows.map(
      (r) =>
        `| ${r.label} | ${r.runs} | ${POINTS.map((p) => pct(r.coverage[p])).join(" | ")} | ${pct(r.triageAgreement)} | ${pct(r.decisionAgreement)} | ${pct(r.attention)} |${withExpected ? ` ${r.recallInFocus === null ? "–" : pct(r.recallInFocus)} |` : ""}`
    ),
    "",
  ];
}
const KIND: Record<FindingKind, string> = { decision: "D", warning: "W", mismatch: "M", candidate: "c" };
/** How a run raised an issue; `c` when a pass proposed it but the review doesn't have it. */
const cell = (kinds: FindingKind[] | null, proposed: boolean) =>
  kinds ? [...new Set(kinds.map((k) => KIND[k]))].join("") : proposed ? "c" : "·";

export function reportMarkdown(title: string, e: Evaluation): string {
  const n = e.runs.length;
  // Issues only proposed (with --candidates) aren't raised by any review.
  const total = e.issues.filter((i) => i.runs > 0).length;
  const runCols = e.runs.map((r) => `r${r.run}`);
  const lines = [
    `# ${title}`,
    "",
    "## Summary",
    "",
    `- **Agreement between runs:** ${pct(e.agreement)} of the issues two runs raise are shared, on average (pairwise overlap).`,
    `- **Issues:** ${total} in all; ${e.byRuns[n - 1] ?? 0} raised by every run, ${e.byRuns[0] ?? 0} by only one run.`,
    `- **By weight:** ${(["high", "medium", "low"] as const)
      .map((w) => `${w} ${e.byWeight[w].inEveryRun}/${e.byWeight[w].issues} in every run`)
      .join(", ")}.`,
    `- **Same form:** ${pct(e.sameForm)} of the issues raised by two runs or more come up the same way each time (as a decision, or not).`,
    `- **Grouping:** the runs group the code ${pct(e.groupingAgreement)} alike (pairs of hunks together or apart in both).`,
    `- **Where you're needed:** two runs give ${pct(e.triageAgreement)} of the hunks the same triage, and share ${pct(e.decisionAgreement)} of the issues they raise as decisions.`,
    `- **Decisions per run:** ${e.spread.decisions.min}–${e.spread.decisions.max} (variation ${pct(e.spread.decisions.variation)}); warnings ${e.spread.warnings.min}–${e.spread.warnings.max}; words ${e.spread.words.min}–${e.spread.words.max}.`,
    ...(e.expected.length > 0
      ? [
          `- **Expected findings found:** ${e.recall.map((r, i) => `run ${e.runs[i]!.run} ${pct(r)}`).join(", ")}.`,
          `- **Expected findings led to** (a decision, a mismatch, or a warning in a group that needs you): ${e.recallInFocus.map((r, i) => `run ${e.runs[i]!.run} ${pct(r)}`).join(", ")}.`,
        ]
      : []),
    ...(e.dropped.occurrences > 0
      ? [
          `- **Dropped while editing:** ${e.dropped.occurrences} times a pass proposed an issue the run's review doesn't raise (${e.dropped.issues} issues, ${e.dropped.high} times of high weight).`,
        ]
      : []),
    "",
    ...reviewerPart(e),
    ...(e.byLabel.length > 1
      ? [
          "## By version",
          "",
          `Agreed issues: the ${e.agreed} issues at least a quarter of all ${n} runs found. Per run on average:`,
          "",
          "| Version | Runs | Agreed issues raised | Agreed issues found (raised or proposed) | Agreed high-weight issues raised | Cost |",
          "|---|---|---|---|---|---|",
          ...e.byLabel.map(
            (l) =>
              `| ${l.label} | ${l.runs} | ${pct(l.agreedRaised)} | ${pct(l.agreedFound)} | ${pct(l.highRaised)} | $${l.costUsd.toFixed(2)} |`
          ),
          "",
        ]
      : []),
    "## Runs",
    "",
    "| Run | Decisions | Scope / risk / pattern / evidence | Warnings | Mismatches | Needs you | Routine / trivial | Changed lines needing you | Words | Minutes to read | Cost | Took |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...e.runs.map(
      (r) =>
        `| ${r.run} | ${r.decisions} | ${POINTS.map((p) => r.points[p]).join(" / ")} | ${r.warnings} | ${r.mismatches} | ${r.needsYou} | ${r.routine} / ${r.trivial} | ${pct(r.attention)} | ${r.words} | ${r.minutes.toFixed(1)} | $${r.costUsd.toFixed(2)} | ${r.durationMin.toFixed(0)} min |`
    ),
    "",
    `## Issues (D decision, W warning, M mismatch, c proposed but dropped, · not found)`,
    "",
    `| Issue | Weight | ${runCols.join(" | ")} |`,
    `|---|---|${runCols.map(() => "---").join("|")}|`,
    ...e.issues.map(
      (i) =>
        `| ${i.name.replace(/\|/g, "/")} | ${i.weight} | ${i.perRun.map((k, r) => cell(k, i.proposed[r]!)).join(" | ")} |`
    ),
  ];
  if (e.expected.length > 0) {
    lines.push(
      "",
      "## Expected findings",
      "",
      `| Finding | Raised by | ${runCols.join(" | ")} |`,
      `|---|---|${runCols.map(() => "---").join("|")}|`,
      ...e.expected.map(
        (x) =>
          `| ${x.text.replace(/\s+/g, " ").replace(/\|/g, "/").slice(0, 140)} | ${x.source ?? ""} | ${x.perRun.map((f) => (f ? "✓" : "·")).join(" | ")} |`
      )
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Several evaluations side by side, one row each: e.g. before and after a prompt change. */
export function summaryMarkdown(rows: { name: string; evaluation: Evaluation }[]): string {
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
  const lines = [
    "| Evaluation | Runs | Points covered | Same triage | Same decisions | Changed lines needing you | Agreement | High in every run | Issues in one run only | Same form | Expected found | Expected led to | Decisions | Warnings | Words | Cost per run |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map(({ name, evaluation: e }) => {
      const cells = [
        name,
        e.runs.length,
        pct(mean(POINTS.map((p) => e.coverage[p]))),
        pct(e.triageAgreement),
        pct(e.decisionAgreement),
        pct(mean(e.runs.map((r) => r.attention))),
        pct(e.agreement),
        `${e.byWeight.high.inEveryRun}/${e.byWeight.high.issues}`,
        `${e.byRuns[0] ?? 0}/${e.issues.filter((i) => i.runs > 0).length}`,
        pct(e.sameForm),
        e.expected.length > 0 ? pct(mean(e.recall)) : "–",
        e.expected.length > 0 ? pct(mean(e.recallInFocus)) : "–",
        e.spread.decisions.mean.toFixed(1),
        e.spread.warnings.mean.toFixed(1),
        Math.round(e.spread.words.mean),
        `$${e.spread.costUsd.mean.toFixed(2)}`,
      ];
      return `| ${cells.join(" | ")} |`;
    }),
  ];
  return `${lines.join("\n")}\n`;
}
