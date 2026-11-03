import type { Generation, PrListing, PrLists, PrRef, ReviewSummary } from "@onion-review/schema";
import { prKey } from "./local-server";

// The dashboard's rows: every PR worth showing, with its review on this machine and its latest
// generation, in three sections. PRs that ask for your review and your own come from GitHub;
// "others" are reviews (and generations) of PRs in neither list, e.g. merged ones, or ones added
// by link.

export interface DashboardRow {
  key: string;
  pr: PrRef;
  /** What GitHub lists about the PR, when it's in one of the lists. */
  listing?: PrListing;
  review?: ReviewSummary;
  /** The newest generation of this PR since the server started. */
  generation?: Generation;
  /** The PR has commits its review doesn't cover: a new round is due. */
  newCommits: boolean;
}

export interface Dashboard {
  reviewRequested: DashboardRow[];
  mine: DashboardRow[];
  others: DashboardRow[];
}

export function buildDashboard(
  prs: PrLists | null,
  reviews: readonly ReviewSummary[],
  generations: readonly Generation[]
): Dashboard {
  const reviewOf = new Map(reviews.map((r) => [prKey(r.pr), r]));
  // Generations come newest first: the first one per PR is its latest.
  const generationOf = new Map<string, Generation>();
  for (const generation of generations) {
    const key = prKey(generation.pr);
    if (!generationOf.has(key)) generationOf.set(key, generation);
  }

  const row = (pr: PrRef, listing?: PrListing): DashboardRow => {
    const key = prKey(pr);
    const review = reviewOf.get(key);
    const generation = generationOf.get(key);
    return {
      key,
      pr: { owner: pr.owner, repo: pr.repo, number: pr.number },
      ...(listing ? { listing } : {}),
      ...(review ? { review } : {}),
      ...(generation ? { generation } : {}),
      newCommits: Boolean(listing && review && listing.headSha !== review.headSha),
    };
  };

  const listed = new Set<string>();
  const section = (listings: readonly PrListing[]) =>
    listings.flatMap((listing) => {
      const key = prKey(listing);
      if (listed.has(key)) return []; // a PR of your own that also asks for your review: once
      listed.add(key);
      return [row(listing, listing)];
    });
  const reviewRequested = section(prs?.reviewRequested ?? []);
  const mine = section(prs?.mine ?? []);

  const otherKeys = new Set<string>();
  const others: DashboardRow[] = [];
  for (const pr of [...reviews.map((r) => r.pr), ...generations.map((g) => g.pr)]) {
    const key = prKey(pr);
    if (listed.has(key) || otherKeys.has(key)) continue;
    otherKeys.add(key);
    others.push(row(pr));
  }
  return { reviewRequested, mine, others };
}

/** What a row shows and offers. */
export interface RowView {
  /** The generation to show instead of the review's status: one running, or one that failed since. */
  generation: Generation | null;
  generating: boolean;
  /** What generating does from here, if it's offered. */
  generate: "generate" | "new-round" | "retry" | null;
}

export function rowView({ generation, review, newCommits }: DashboardRow): RowView {
  const generating = generation?.state === "running";
  const failed =
    generation?.state === "failed" && (!review || Date.parse(review.generatedAt) < Date.parse(generation.startedAt));
  return {
    generation: generating || failed ? generation : null,
    generating,
    generate: !review ? "generate" : failed ? "retry" : newCommits ? "new-round" : null,
  };
}
