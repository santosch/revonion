import type { HistoryEntry, Person, ReviewVerdict } from "@revonion/schema";

// A PR's history as the submit page shows it: where the reviewer stands, and what happened in
// order, with commits that came in one after another as one row.

type Review = Extract<HistoryEntry, { kind: "review" }>;
type Requested = Extract<HistoryEntry, { kind: "requested" }>;
type Commit = Extract<HistoryEntry, { kind: "commit" }>;
type Event = Extract<HistoryEntry, { kind: "force-pushed" | "ready" | "draft" | "merged" | "closed" | "reopened" }>;

/** Where the signed-in user stands on the PR: their review that counts, and how many commits came after it. */
export interface Standing {
  verdict: ReviewVerdict;
  at: string;
  url: string;
  /** Commits of the PR after the one it was given on. */
  commitsSince: number;
  /** It was given on the commit reviewed here. */
  onReviewed: boolean;
}

/**
 * As on GitHub, the latest review that approves, asks for changes or was dismissed counts; a review
 * with only comments counts when there is none of those.
 */
export function standing(history: HistoryEntry[], reviewed: string): Standing | null {
  const mine = history.filter((e): e is Review => e.kind === "review" && e.mine);
  const counts = mine.findLast((r) => r.verdict !== "COMMENTED") ?? mine.at(-1);
  if (!counts) return null;
  const commits = history.filter((e) => e.kind === "commit");
  const on = counts.commit ? commits.findIndex((c) => c.oid === counts.commit) : -1;
  const commitsSince = on >= 0 ? commits.length - on - 1 : commits.filter((c) => c.at > counts.at).length;
  return {
    verdict: counts.verdict,
    at: counts.at,
    url: counts.url,
    commitsSince,
    onReviewed: counts.commit === reviewed,
  };
}

export type HistoryRow =
  | {
      kind: "commits";
      key: string;
      at: string;
      commits: Commit[];
      authors: Person[];
      reviewed: boolean;
      newer: boolean;
    }
  | { kind: "requested"; key: string; at: string; by: Person | null; reviewers: Requested["reviewer"][] }
  | (Review & { key: string })
  | (Event & { key: string });

const same = (a: Person | null, b: Person | null) => a?.login === b?.login;

/**
 * The history as rows: commits one after another as one (split after the commit reviewed here, so
 * what came in since shows as such), requests for reviews made together as one.
 */
export function historyRows(history: HistoryEntry[], reviewed: string): HistoryRow[] {
  const rows: HistoryRow[] = [];
  // Commits after the one reviewed here are newer than the review (none when it was pushed over).
  let past = false;
  for (const [i, entry] of history.entries()) {
    const last = rows.at(-1);
    if (entry.kind === "commit") {
      const run = last?.kind === "commits" && !last.reviewed ? last : null;
      if (run) {
        run.commits.push(entry);
        run.at = entry.at;
        if (!run.authors.some((a) => same(a, entry.author))) run.authors.push(entry.author);
        run.reviewed = entry.oid === reviewed;
      } else {
        rows.push({
          kind: "commits",
          key: entry.oid,
          at: entry.at,
          commits: [entry],
          authors: [entry.author],
          reviewed: entry.oid === reviewed,
          newer: past,
        });
      }
      if (entry.oid === reviewed) past = true;
    } else if (entry.kind === "requested") {
      if (last?.kind === "requested" && same(last.by, entry.by)) last.reviewers.push(entry.reviewer);
      else
        rows.push({
          kind: "requested",
          key: `requested-${i}`,
          at: entry.at,
          by: entry.by,
          reviewers: [entry.reviewer],
        });
    } else if (entry.kind === "closed" && last?.kind === "merged") {
      // GitHub closes what it merges: the merge says it.
    } else if (entry.kind === "review") {
      rows.push({ ...entry, key: entry.id });
    } else {
      rows.push({ ...entry, key: `${entry.kind}-${i}` });
    }
  }
  return rows;
}

/** How many commits came in after the one reviewed here (none when it isn't in the history). */
export function commitsAfter(history: HistoryEntry[], reviewed: string): number {
  const commits = history.filter((e) => e.kind === "commit");
  const at = commits.findIndex((c) => c.oid === reviewed);
  return at < 0 ? 0 : commits.length - at - 1;
}

/** A comment's text on one line, without its Markdown and HTML. */
export const excerpt = (body: string) =>
  body
    .replace(/<[^>]+>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
