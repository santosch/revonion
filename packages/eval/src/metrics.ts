import type { ReviewBundle } from "@revonion/schema";
import type { Finding, FindingKind } from "./findings.ts";
import type { Expected, Matching, Weight } from "./match.ts";
import { readingStats } from "./stats.ts";

// The numbers that say how alike the runs of one PR are: what each run produced, which issues come
// back in every run and which only once, whether an issue keeps its form (decision or warning),
// whether the runs group the code alike, and how many of the expected findings each run finds.

export interface RunResult {
  run: number;
  bundle: ReviewBundle;
  durationMs: number;
}

export interface RunNumbers {
  run: number;
  decisions: number;
  warnings: number;
  mismatches: number;
  needsYou: number;
  routine: number;
  words: number;
  minutes: number;
  costUsd: number;
  durationMin: number;
}

export interface Spread {
  min: number;
  max: number;
  mean: number;
  /** Standard deviation over the mean: 0 when all runs agree. */
  variation: number;
}

export interface IssueRow {
  name: string;
  weight: Weight;
  /** Per run (index 0 is run 1): how the run raised it, or null when it didn't. */
  perRun: (FindingKind[] | null)[];
  runs: number;
}

export interface Evaluation {
  runs: RunNumbers[];
  spread: Record<"decisions" | "warnings" | "words" | "costUsd", Spread>;
  issues: IssueRow[];
  /** How many issues come up in exactly k runs, for k = 1…N. */
  byRuns: number[];
  /** Mean over pairs of runs of |shared issues| / |issues of either|. */
  agreement: number;
  /** Per weight: issues, and how many of them every run found. */
  byWeight: Record<Weight, { issues: number; inEveryRun: number }>;
  /** Of the issues found in two or more runs, the share every run raised the same way. */
  sameForm: number;
  /** Mean over pairs of runs: the share of pairs of hunks both runs put together or both apart. */
  groupingAgreement: number;
  expected: { id: string; text: string; source?: string; perRun: boolean[] }[];
  /** Per run: the share of the expected findings it found. */
  recall: number[];
}

function spreadOf(values: number[]): Spread {
  const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
  const deviation = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / Math.max(1, values.length));
  return {
    min: Math.min(...values),
    max: Math.max(...values),
    mean,
    variation: mean === 0 ? 0 : deviation / mean,
  };
}

function numbersOf({ run, bundle, durationMs }: RunResult): RunNumbers {
  const stats = readingStats(bundle);
  return {
    run,
    decisions: bundle.questions.length,
    warnings: bundle.warnings.length,
    mismatches: bundle.layers.bigPicture.mismatches.length,
    needsYou: bundle.groups.filter((g) => g.triage.level === "needs-you").length,
    routine: bundle.groups.filter((g) => g.triage.level === "routine").length,
    words: stats.words,
    minutes: stats.minutes,
    costUsd: bundle.generator.runs.reduce((sum, r) => sum + r.costUsd, 0),
    durationMin: durationMs / 60_000,
  };
}

const pairs = <T>(items: T[]): [T, T][] => items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));

/**
 * How alike two runs group the code: over every pair of hunks both runs analysed, the share both
 * put in one group or both in different groups (the Rand index). Proven-harmless hunks are left
 * out: the tooling, not the model, groups them.
 */
export function groupingAgreement(a: ReviewBundle, b: ReviewBundle): number {
  const groupOf = (bundle: ReviewBundle) => {
    const map = new Map<string, string>();
    for (const g of bundle.groups) {
      if (g.triage.level === "verified-harmless") continue;
      for (const h of g.hunkIds) map.set(h, g.id);
    }
    return map;
  };
  const ga = groupOf(a);
  const gb = groupOf(b);
  const hunks = [...ga.keys()].filter((h) => gb.has(h));
  if (hunks.length < 2) return 1;
  let agree = 0;
  let total = 0;
  for (const [x, y] of pairs(hunks)) {
    total++;
    if ((ga.get(x) === ga.get(y)) === (gb.get(x) === gb.get(y))) agree++;
  }
  return agree / total;
}

export function evaluate(
  results: RunResult[],
  findings: Finding[],
  matching: Matching,
  expected: Expected[]
): Evaluation {
  const runs = results.map(numbersOf);
  const n = results.length;
  const byId = new Map(findings.map((f) => [f.id, f]));

  const order: Record<Weight, number> = { high: 0, medium: 1, low: 2 };
  const issues: IssueRow[] = matching.issues
    .map((issue) => {
      const perRun = results.map(({ run }) => {
        const kinds = issue.findings
          .map((id) => byId.get(id)!)
          .filter((f) => f.run === run)
          .map((f) => f.kind);
        return kinds.length > 0 ? kinds : null;
      });
      return { name: issue.name, weight: issue.weight, perRun, runs: perRun.filter(Boolean).length };
    })
    .toSorted((a, b) => b.runs - a.runs || order[a.weight] - order[b.weight] || a.name.localeCompare(b.name));

  const byRuns = Array.from({ length: n }, (_, k) => issues.filter((i) => i.runs === k + 1).length);
  const setOf = (index: number) => new Set(issues.flatMap((issue, i) => (issue.perRun[index] ? [i] : [])));
  const agreement =
    n < 2
      ? 1
      : pairs(results.map((_, i) => setOf(i)))
          .map(([a, b]) => {
            const union = new Set([...a, ...b]).size;
            return union === 0 ? 1 : [...a].filter((x) => b.has(x)).length / union;
          })
          .reduce((s, v) => s + v, 0) / pairs(results).length;

  const byWeight = Object.fromEntries(
    (["high", "medium", "low"] as const).map((w) => {
      const of = issues.filter((i) => i.weight === w);
      return [w, { issues: of.length, inEveryRun: of.filter((i) => i.runs === n).length }];
    })
  ) as Evaluation["byWeight"];

  // An issue keeps its form when every run that raised it did so the same way (a decision, or not).
  const repeated = issues.filter((i) => i.runs >= 2);
  const asDecision = (kinds: FindingKind[]) => kinds.includes("decision");
  const sameForm =
    repeated.length === 0
      ? 1
      : repeated.filter((i) => new Set(i.perRun.filter((k) => k !== null).map((k) => asDecision(k))).size === 1)
          .length / repeated.length;

  const groupingPairs = pairs(results.map((r) => r.bundle));
  const grouping =
    groupingPairs.length === 0
      ? 1
      : groupingPairs.reduce((s, [a, b]) => s + groupingAgreement(a, b), 0) / groupingPairs.length;

  const covered = new Map(matching.expected.map((e) => [e.id, e.findings]));
  const expectedRows = expected.map((e) => {
    const runsFound = new Set((covered.get(e.id) ?? []).map((id) => byId.get(id)?.run));
    return { ...e, perRun: results.map(({ run }) => runsFound.has(run)) };
  });
  const recall = results.map((_, i) =>
    expected.length === 0 ? 1 : expectedRows.filter((e) => e.perRun[i]).length / expected.length
  );

  return {
    runs,
    spread: {
      decisions: spreadOf(runs.map((r) => r.decisions)),
      warnings: spreadOf(runs.map((r) => r.warnings)),
      words: spreadOf(runs.map((r) => r.words)),
      costUsd: spreadOf(runs.map((r) => r.costUsd)),
    },
    issues,
    byRuns,
    agreement,
    byWeight,
    sameForm,
    groupingAgreement: grouping,
    expected: expectedRows,
    recall,
  };
}
