import type { FindingKind } from "./findings.ts";
import type { Evaluation } from "./metrics.ts";

// The evaluation as Markdown: the summary first, then each run's numbers, every issue with the
// runs that raised it, and the expected findings.

const pct = (share: number) => `${Math.round(share * 100)}%`;
const KIND: Record<FindingKind, string> = { decision: "D", warning: "W", mismatch: "M" };
const cell = (kinds: FindingKind[] | null) => (kinds ? [...new Set(kinds.map((k) => KIND[k]))].join("") : "·");

export function reportMarkdown(title: string, e: Evaluation): string {
  const n = e.runs.length;
  const total = e.issues.length;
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
    `- **Decisions per run:** ${e.spread.decisions.min}–${e.spread.decisions.max} (variation ${pct(e.spread.decisions.variation)}); warnings ${e.spread.warnings.min}–${e.spread.warnings.max}; words ${e.spread.words.min}–${e.spread.words.max}.`,
    ...(e.expected.length > 0
      ? [`- **Expected findings found:** ${e.recall.map((r, i) => `run ${i + 1} ${pct(r)}`).join(", ")}.`]
      : []),
    "",
    "## Runs",
    "",
    "| Run | Decisions | Warnings | Mismatches | Needs you | Routine | Words | Minutes to read | Cost | Took |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...e.runs.map(
      (r) =>
        `| ${r.run} | ${r.decisions} | ${r.warnings} | ${r.mismatches} | ${r.needsYou} | ${r.routine} | ${r.words} | ${r.minutes.toFixed(1)} | $${r.costUsd.toFixed(2)} | ${r.durationMin.toFixed(0)} min |`
    ),
    "",
    `## Issues (D decision, W warning, M mismatch, · not raised)`,
    "",
    `| Issue | Weight | ${runCols.join(" | ")} |`,
    `|---|---|${runCols.map(() => "---").join("|")}|`,
    ...e.issues.map((i) => `| ${i.name.replace(/\|/g, "/")} | ${i.weight} | ${i.perRun.map(cell).join(" | ")} |`),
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
