import type { HistoryEntry, Person, Reviewer, ReviewVerdict } from "@revonion/schema";

// A PR's reviews as the submit page shows them: where the signed-in user stands, and where every
// reviewer stands.

type Review = Extract<HistoryEntry, { kind: "review" }>;
type Commit = Extract<HistoryEntry, { kind: "commit" }>;

/** As on GitHub: the latest review that approves, asks for changes or was dismissed; else the latest with comments. */
const counting = (reviews: Review[]) => reviews.findLast((r) => r.verdict !== "COMMENTED") ?? reviews.at(-1);

/** How many of the PR's commits came after the one a review was given on. */
function commitsSince(commits: Commit[], review: Review): number {
  const on = review.commit ? commits.findIndex((c) => c.oid === review.commit) : -1;
  return on >= 0 ? commits.length - on - 1 : commits.filter((c) => c.at > review.at).length;
}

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

export function standing(history: HistoryEntry[], reviewed: string): Standing | null {
  const counts = counting(history.filter((e): e is Review => e.kind === "review" && e.mine));
  if (!counts) return null;
  return {
    verdict: counts.verdict,
    at: counts.at,
    url: counts.url,
    commitsSince: commitsSince(
      history.filter((e) => e.kind === "commit"),
      counts
    ),
    onReviewed: counts.commit === reviewed,
  };
}

/** One reviewer of the PR: their review that counts, or that they were asked and haven't reviewed yet. */
export interface ReviewerTile {
  key: string;
  who: Person | { team: string };
  mine: boolean;
  /** Their review that counts, with how many commits came after it; null while they haven't reviewed. */
  review: (Review & { commitsSince: number }) | null;
  /** When they were asked (again) for a review they haven't given yet. */
  asked: string | null;
}

const keyOf = (who: Person | { team: string }) => ("login" in who ? who.login : `team:${who.team}`);

/**
 * Everyone who reviewed the PR or was asked to, the PR's author aside: newest review first, then
 * those still asked without a review. Who is asked comes from the PR as GitHub lists it now
 * (`reviewers`), else from the requests in the history after a reviewer's last review.
 */
export function reviewerTiles(
  history: HistoryEntry[],
  reviewers: Reviewer[] | undefined,
  author: string
): ReviewerTile[] {
  const commits = history.filter((e) => e.kind === "commit");
  const reviewsBy = new Map<string, Review[]>();
  const askedBy = new Map<string, { who: Person | { team: string }; at: string }>();
  for (const entry of history) {
    if (entry.kind === "review" && entry.author.login !== author) {
      reviewsBy.set(entry.author.login, [...(reviewsBy.get(entry.author.login) ?? []), entry]);
    } else if (entry.kind === "requested") {
      askedBy.set(keyOf(entry.reviewer), { who: entry.reviewer, at: entry.at });
    }
  }
  const listed = reviewers && new Map(reviewers.map((r) => [keyOf(r.who), r]));
  const tiles: ReviewerTile[] = [...reviewsBy].map(([login, reviews]) => {
    const review = counting(reviews)!;
    const request = askedBy.get(login);
    const asked = listed
      ? listed.get(login)?.state === "requested"
      : request !== undefined && request.at > reviews.at(-1)!.at;
    return {
      key: login,
      who: review.author,
      mine: review.mine,
      review: { ...review, commitsSince: commitsSince(commits, review) },
      asked: asked ? (request?.at ?? "") : null,
    };
  });
  // Asked and not reviewed yet.
  const waiting = listed
    ? [...listed.values()]
        .filter((r) => r.state === "requested")
        .map((r) => ({ who: r.who, at: askedBy.get(keyOf(r.who))?.at ?? "" }))
    : [...askedBy.values()];
  for (const { who, at } of waiting) {
    if (reviewsBy.has(keyOf(who)) || keyOf(who) === author) continue;
    tiles.push({ key: keyOf(who), who, mine: false, review: null, asked: at });
  }
  return tiles.toSorted((a, b) => {
    if (a.review && b.review) return b.review.at.localeCompare(a.review.at);
    if (a.review || b.review) return a.review ? -1 : 1;
    return (b.asked ?? "").localeCompare(a.asked ?? "");
  });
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
