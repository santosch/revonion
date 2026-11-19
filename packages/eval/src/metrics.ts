import type { Hunk, ReviewBundle } from "@revonion/schema";
import { pointOf, POINTS, type Finding, type FindingKind, type Point } from "./findings.ts";
import type { Expected, Matching, Weight } from "./match.ts";
import { readingStats } from "./stats.ts";

// The numbers that say how alike the runs of one PR are: what each run produced, which issues come
// back in every run and which only once, whether an issue keeps its form (decision or warning),
// whether the runs group the code alike, and how many of the expected findings each run finds.
//
// And the reviewer's part, what the review is for: does every run ask about each point a human is
// needed for (whether to build it, risky code, patterns, evidence), do the runs agree on which code
// needs the reviewer and on the decisions, and how much of the code they send the reviewer to.

export interface RunResult {
  run: number;
  bundle: ReviewBundle;
  durationMs: number;
  /** The evaluation it comes from, when several are compared as one pool (e.g. "v2"). */
  label?: string;
}

export interface RunNumbers {
  run: number;
  decisions: number;
  warnings: number;
  mismatches: number;
  needsYou: number;
  routine: number;
  trivial: number;
  /** The share of the changed lines to go through (not proven harmless) in groups that need the reviewer. */
  attention: number;
  /** Decisions per human point. */
  points: Record<Point, number>;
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
  /** Per run (index 0 is run 1): how the run's review raised it, or null when it didn't. */
  perRun: (FindingKind[] | null)[];
  /** Per run: whether a pass proposed it (whatever the review made of it). */
  proposed: boolean[];
  /** Runs whose review raised it. */
  runs: number;
  /** Runs that found it: raised it, or had it proposed. */
  found: number;
}

/** How one version of the analysis does in a pool of several, per run on average. */
export interface LabelRow {
  label: string;
  runs: number;
  /** The share of the pool's agreed issues its reviews raise. */
  agreedRaised: number | null;
  /** The share of the pool's agreed issues its passes found (raised or only proposed). */
  agreedFound: number | null;
  /** The same for the agreed issues of high weight. */
  highRaised: number | null;
  costUsd: number;
  /** Per human point, the share of its runs with a decision about it. */
  coverage: Record<Point, number>;
  /** Between its own runs: see Evaluation. */
  triageAgreement: number | null;
  decisionAgreement: number | null;
  attention: number;
  /** The share of the expected findings the review leads to, per run on average; null without any. */
  recallInFocus: number | null;
}

export interface Evaluation {
  runs: RunNumbers[];
  spread: Record<"decisions" | "warnings" | "words" | "costUsd", Spread>;
  issues: IssueRow[];
  /** How many issues come up in exactly k runs, for k = 1…N. */
  byRuns: number[];
  /** Mean over pairs of runs of |shared issues| / |issues of either|. */
  agreement: number | null;
  /** Per weight: issues some review raised, and how many of them every run raised. */
  byWeight: Record<Weight, { issues: number; inEveryRun: number }>;
  /** Of the issues found in two or more runs, the share every run raised the same way. */
  sameForm: number | null;
  /** Mean over pairs of runs: the share of pairs of hunks both runs put together or both apart. */
  groupingAgreement: number | null;
  /** Mean over pairs of runs: the share of hunks both give the same triage level; null with one run. */
  triageAgreement: number | null;
  /** Like `agreement`, for the issues raised as decisions only. */
  decisionAgreement: number | null;
  /** Per human point, the share of runs with a decision about it. */
  coverage: Record<Point, number>;
  expected: { id: string; text: string; source?: string; perRun: boolean[]; inFocus: boolean[] }[];
  /** Per run: the share of the expected findings it found. */
  recall: number[];
  /** Per run: the share of the expected findings its review leads the reviewer to (see Finding.inFocus). */
  recallInFocus: number[];
  /** Found by a pass but not in the run's review, over all runs: how often, and in how many issues. */
  dropped: { occurrences: number; issues: number; high: number };
  /**
   * The pool's agreed issues: found by at least a quarter of the runs (and two). What a version
   * misses of them is likely a real miss, not a matter of taste.
   */
  agreed: number;
  byLabel: LabelRow[];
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

const changedLines = (hunk: Hunk) => hunk.patch.split("\n").filter((line) => /^[+-]/.test(line)).length;

/** The share of the changed lines to go through (not proven harmless) in groups that need the reviewer. */
export function attentionOf(bundle: ReviewBundle): number {
  const lines = new Map(bundle.files.flatMap((f) => f.hunks.map((h) => [h.id, changedLines(h)] as const)));
  let all = 0;
  let focus = 0;
  for (const g of bundle.groups) {
    if (g.triage.level === "verified-harmless") continue;
    const n = g.hunkIds.reduce((sum, id) => sum + (lines.get(id) ?? 0), 0);
    all += n;
    if (g.triage.level === "needs-you") focus += n;
  }
  return all === 0 ? 0 : focus / all;
}

function numbersOf({ run, bundle, durationMs }: RunResult): RunNumbers {
  const stats = readingStats(bundle);
  const points = Object.fromEntries(POINTS.map((p) => [p, 0])) as Record<Point, number>;
  for (const q of bundle.questions) {
    const point = pointOf(q.kind);
    if (point) points[point]++;
  }
  return {
    run,
    decisions: bundle.questions.length,
    warnings: bundle.warnings.length,
    mismatches: bundle.layers.bigPicture.mismatches.length,
    needsYou: bundle.groups.filter((g) => g.triage.level === "needs-you").length,
    routine: bundle.groups.filter((g) => g.triage.level === "routine").length,
    trivial: bundle.groups.filter((g) => g.triage.level === "trivial").length,
    attention: attentionOf(bundle),
    points,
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

/**
 * How alike two runs judge where the reviewer is needed: the share of hunks both give the same
 * triage. Hunks proven harmless in both are left out: the tooling, not the model, proves them.
 */
export function triageAgreement(a: ReviewBundle, b: ReviewBundle): number {
  const levelOf = (bundle: ReviewBundle) =>
    new Map(bundle.groups.flatMap((g) => g.hunkIds.map((h) => [h, g.triage.level] as const)));
  const la = levelOf(a);
  const lb = levelOf(b);
  const hunks = [...la.keys()].filter(
    (h) => lb.has(h) && !(la.get(h) === "verified-harmless" && lb.get(h) === "verified-harmless")
  );
  if (hunks.length === 0) return 1;
  return hunks.filter((h) => la.get(h) === lb.get(h)).length / hunks.length;
}

/** The mean of `f` over every pair of `items`; null with fewer than two (nothing to compare). */
function meanOverPairs<T>(items: T[], f: (a: T, b: T) => number): number | null {
  const all = pairs(items);
  return all.length === 0 ? null : all.reduce((sum, [a, b]) => sum + f(a, b), 0) / all.length;
}

/** The overlap of two sets: shared over either, 1 when both are empty. */
function jaccard(a: Set<number>, b: Set<number>): number {
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 1 : [...a].filter((x) => b.has(x)).length / union;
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
      const own = issue.findings.map((id) => byId.get(id)!);
      const perRun = results.map(({ run }) => {
        const kinds = own.filter((f) => f.run === run && f.kind !== "candidate").map((f) => f.kind);
        return kinds.length > 0 ? kinds : null;
      });
      const proposed = results.map(({ run }) => own.some((f) => f.run === run && f.kind === "candidate"));
      return {
        name: issue.name,
        weight: issue.weight,
        perRun,
        proposed,
        runs: perRun.filter(Boolean).length,
        found: perRun.filter((k, i) => k || proposed[i]).length,
      };
    })
    .toSorted(
      (a, b) =>
        b.runs - a.runs || b.found - a.found || order[a.weight] - order[b.weight] || a.name.localeCompare(b.name)
    );

  const byRuns = Array.from({ length: n }, (_, k) => issues.filter((i) => i.runs === k + 1).length);
  // Proposed in a run whose review doesn't raise it: dropped while the review was made.
  const droppedIn = (i: IssueRow) => i.proposed.filter((p, r) => p && !i.perRun[r]).length;
  const dropped = {
    occurrences: issues.reduce((s, i) => s + droppedIn(i), 0),
    issues: issues.filter((i) => droppedIn(i) > 0).length,
    high: issues.filter((i) => i.weight === "high").reduce((s, i) => s + droppedIn(i), 0),
  };
  const agreedIssues = issues.filter((i) => i.found >= Math.max(2, Math.ceil(n / 4)));
  const share = (rows: IssueRow[], at: number, raised: boolean) =>
    rows.filter((i) => i.perRun[at] || (!raised && i.proposed[at])).length / rows.length;
  const highAgreed = agreedIssues.filter((i) => i.weight === "high");

  // The issues a run raised, and those it raised as a decision, by their index in `issues`.
  const setOf = (index: number, kind?: FindingKind) =>
    new Set(issues.flatMap((issue, i) => (issue.perRun[index]?.some((k) => !kind || k === kind) ? [i] : [])));
  const raised = results.map((_, i) => setOf(i));
  const decided = results.map((_, i) => setOf(i, "decision"));
  const all = results.map((_, i) => i);
  const coverageOf = (at: number[]) =>
    Object.fromEntries(
      POINTS.map((p) => [p, at.filter((i) => runs[i]!.points[p] > 0).length / Math.max(1, at.length)])
    ) as Record<Point, number>;
  const triageOf = (at: number[]) =>
    meanOverPairs(at, (a, b) => triageAgreement(results[a]!.bundle, results[b]!.bundle));
  const decisionsAlike = (at: number[]) => meanOverPairs(at, (a, b) => jaccard(decided[a]!, decided[b]!));
  const agreement = meanOverPairs(all, (a, b) => jaccard(raised[a]!, raised[b]!));

  const byWeight = Object.fromEntries(
    (["high", "medium", "low"] as const).map((w) => {
      const of = issues.filter((i) => i.weight === w && i.runs > 0);
      return [w, { issues: of.length, inEveryRun: of.filter((i) => i.runs === n).length }];
    })
  ) as Evaluation["byWeight"];

  // An issue keeps its form when every run that raised it did so the same way (a decision, or not).
  const repeated = issues.filter((i) => i.runs >= 2);
  const asDecision = (kinds: FindingKind[]) => kinds.includes("decision");
  const sameForm =
    repeated.length === 0
      ? null
      : repeated.filter((i) => new Set(i.perRun.filter((k) => k !== null).map((k) => asDecision(k))).size === 1)
          .length / repeated.length;

  const grouping = meanOverPairs(
    results.map((r) => r.bundle),
    groupingAgreement
  );

  const covered = new Map(matching.expected.map((e) => [e.id, e.findings]));
  const expectedRows = expected.map((e) => {
    // Found means raised by the run's review; a proposal the review dropped doesn't count.
    const raisedBy = (covered.get(e.id) ?? []).flatMap((id) => {
      const f = byId.get(id);
      return f && f.kind !== "candidate" ? [f] : [];
    });
    const runsFound = new Set(raisedBy.map((f) => f.run));
    const runsInFocus = new Set(raisedBy.filter((f) => f.inFocus).map((f) => f.run));
    return {
      ...e,
      perRun: results.map(({ run }) => runsFound.has(run)),
      inFocus: results.map(({ run }) => runsInFocus.has(run)),
    };
  });
  const shareOfExpected = (at: number, of: "perRun" | "inFocus") =>
    expected.length === 0 ? 1 : expectedRows.filter((e) => e[of][at]).length / expected.length;
  const recall = all.map((i) => shareOfExpected(i, "perRun"));
  const recallInFocus = all.map((i) => shareOfExpected(i, "inFocus"));

  const labels = [...new Set(results.map((r) => r.label ?? ""))];
  const byLabel: LabelRow[] = labels.map((label) => {
    const at = all.filter((i) => (results[i]!.label ?? "") === label);
    const mean = (f: (i: number) => number) => at.reduce((s, i) => s + f(i), 0) / Math.max(1, at.length);
    return {
      label,
      runs: at.length,
      agreedRaised: agreedIssues.length === 0 ? null : mean((i) => share(agreedIssues, i, true)),
      agreedFound: agreedIssues.length === 0 ? null : mean((i) => share(agreedIssues, i, false)),
      highRaised: highAgreed.length === 0 ? null : mean((i) => share(highAgreed, i, true)),
      costUsd: mean((i) => runs[i]!.costUsd),
      coverage: coverageOf(at),
      triageAgreement: triageOf(at),
      decisionAgreement: decisionsAlike(at),
      attention: mean((i) => runs[i]!.attention),
      recallInFocus: expected.length === 0 ? null : mean((i) => recallInFocus[i]!),
    };
  });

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
    triageAgreement: triageOf(all),
    decisionAgreement: decisionsAlike(all),
    coverage: coverageOf(all),
    expected: expectedRows,
    recall,
    recallInFocus,
    dropped,
    agreed: agreedIssues.length,
    byLabel,
  };
}
