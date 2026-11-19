import type { Generation, Person, PrListing, PrLists, PrRef, ReviewSummary } from "@revonion/schema";
import { prKey } from "./local-server";

// The dashboard's rows: every PR worth showing, with its review on this machine and its latest
// generation, in three sections. PRs that ask for your review and your own come from GitHub's
// lists; "others" are reviews (and generations) of PRs in neither list, e.g. merged ones, or ones
// added by link, with what GitHub shows about each.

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
      // A PR that's merged or closed gets no new round.
      newCommits: Boolean(
        listing &&
        review &&
        listing.headSha !== review.headSha &&
        listing.state !== "merged" &&
        listing.state !== "closed"
      ),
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

  // GitHub's listing of the other reviews' PRs, once it's read: the same row as in the lists.
  const otherListing = new Map((prs?.others ?? []).map((listing) => [prKey(listing), listing]));
  const otherKeys = new Set<string>();
  const others: DashboardRow[] = [];
  for (const pr of [...reviews.map((r) => r.pr), ...generations.map((g) => g.pr)]) {
    const key = prKey(pr);
    if (listed.has(key) || otherKeys.has(key)) continue;
    otherKeys.add(key);
    others.push(row(pr, otherListing.get(key)));
  }
  return { reviewRequested, mine, others };
}

/** What a row shows and offers. */
export interface RowView {
  /**
   * The generation to show instead of the review's status: one running, or one that failed or was
   * cancelled after the review was made.
   */
  generation: Generation | null;
  generating: boolean;
  /** What generating does from here, if it's offered. */
  generate: "generate" | "new-round" | "retry" | null;
}

export function rowView({ generation, review, newCommits }: DashboardRow): RowView {
  const generating = generation?.state === "running";
  const stopped =
    (generation?.state === "failed" || generation?.state === "cancelled") &&
    (!review || Date.parse(review.generatedAt) < Date.parse(generation.startedAt));
  return {
    generation: generating || stopped ? generation : null,
    generating,
    generate: !review ? "generate" : stopped ? "retry" : newCommits ? "new-round" : null,
  };
}

// ─── Filters ─────────────────────────────────────────────────────────────────

export interface PrFilter {
  /** Words that the title, the PR's place (owner/repo#number) or the author must all contain. */
  text: string;
  /** Only this author's PRs; null for anyone's. */
  author: string | null;
  drafts: "all" | "ready" | "drafts";
}

export const NO_FILTER: PrFilter = { text: "", author: null, drafts: "all" };

export const isFiltering = (filter: PrFilter) =>
  filter.text.trim() !== "" || filter.author !== null || filter.drafts !== "all";

export function matches(row: DashboardRow, filter: PrFilter): boolean {
  const author = row.listing?.author.login ?? row.review?.pr.author;
  const draft = row.listing?.isDraft ?? row.review?.pr.isDraft ?? false;
  if (filter.author !== null && author !== filter.author) return false;
  if (filter.drafts === "ready" && draft) return false;
  if (filter.drafts === "drafts" && !draft) return false;
  const haystack = [row.listing?.title ?? row.review?.pr.title ?? "", row.key, author ?? ""].join(" ").toLowerCase();
  return filter.text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/** The authors of the listed PRs, the most frequent first, to filter by. */
export function authorsOf(dashboard: Dashboard): Person[] {
  const count = new Map<string, { person: Person; n: number }>();
  for (const row of [...dashboard.reviewRequested, ...dashboard.mine]) {
    const person = row.listing?.author;
    if (!person) continue;
    const seen = count.get(person.login);
    count.set(person.login, { person, n: (seen?.n ?? 0) + 1 });
  }
  return [...count.values()]
    .toSorted((a, b) => b.n - a.n || a.person.login.localeCompare(b.person.login))
    .map(({ person }) => person);
}

// ─── Greeting ────────────────────────────────────────────────────────────────

/** "Good morning, Ann": by the hour, with the first name GitHub knows (else the login). */
export function greeting(now: Date, viewer: PrLists["viewer"] | undefined): string {
  const hour = now.getHours();
  const part = hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 18 ? "Good afternoon" : "Good evening";
  const name = viewer?.name?.trim().split(/\s+/)[0] || viewer?.login;
  return name ? `${part}, ${name}` : part;
}

/** What waits for the reviewer: PRs that ask for their review, and how many have a review ready. */
export function waiting(dashboard: Dashboard): { requested: number; prepared: number } {
  const rows = dashboard.reviewRequested;
  return {
    requested: rows.length,
    prepared: rows.filter((row) => row.review && !row.newCommits).length,
  };
}
