import type { HistoryEntry, Person, Reviewer, ReviewerState, ReviewVerdict } from "@revonion/schema";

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

/** One reviewer of the PR: where they stand, from their review that counts or GitHub's list. */
export interface ReviewerTile {
  key: string;
  who: Person | { team: string };
  mine: boolean;
  /** Their verdict; null while they haven't reviewed. */
  verdict: ReviewVerdict | null;
  /**
   * Their review that counts, with how many commits came after it; null while they haven't
   * reviewed, or when only GitHub's list knows it (it's older than the history here).
   */
  review: (Review & { commitsSince: number }) | null;
  /** When they were asked (again) for a review they haven't given yet. */
  asked: string | null;
}

const keyOf = (who: Person | { team: string }) => ("login" in who ? who.login : `team:${who.team}`);

const LISTED_VERDICT: Partial<Record<ReviewerState, ReviewVerdict>> = {
  "approved": "APPROVED",
  "changes-requested": "CHANGES_REQUESTED",
  "commented": "COMMENTED",
  "dismissed": "DISMISSED",
};

/** What GitHub tells about the PR besides its history. */
export interface ReviewersNow {
  /** GitHub's current list of reviewers, without the signed-in user. */
  reviewers?: Reviewer[];
  /** When the signed-in user was last asked to review. */
  requestedAt?: string;
  author: string;
  viewer?: Person;
}

/**
 * Everyone who reviewed the PR or was asked to, the PR's author aside: newest review first, then
 * those whose review is older than the history, then those still waited for. Who is asked comes
 * from GitHub's current list when it's there, else from the requests in the history after a
 * reviewer's last review; for the signed-in user, whom the list leaves out, always the latter.
 */
export function reviewerTiles(history: HistoryEntry[], now: ReviewersNow): ReviewerTile[] {
  const { author, viewer } = now;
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
  if (viewer && now.requestedAt && (askedBy.get(viewer.login)?.at ?? "") < now.requestedAt) {
    askedBy.set(viewer.login, { who: viewer, at: now.requestedAt });
  }
  const listed =
    now.reviewers && new Map(now.reviewers.filter((r) => keyOf(r.who) !== viewer?.login).map((r) => [keyOf(r.who), r]));
  /** When a reviewer was asked for a review they haven't given yet, if they were. */
  const askedNow = (key: string, lastReview?: string): string | null => {
    const request = askedBy.get(key);
    if (listed && key !== viewer?.login) return listed.get(key)?.state === "requested" ? (request?.at ?? "") : null;
    return request && (!lastReview || request.at > lastReview) ? request.at : null;
  };

  const tiles: ReviewerTile[] = [...reviewsBy].map(([login, reviews]) => {
    const review = counting(reviews)!;
    return {
      key: login,
      who: review.author,
      mine: review.mine,
      verdict: review.verdict,
      review: { ...review, commitsSince: commitsSince(commits, review) },
      asked: askedNow(login, reviews.at(-1)!.at),
    };
  });
  const has = (key: string) => key === author || tiles.some((t) => t.key === key);
  // Reviews older than the history here, as GitHub lists them.
  for (const reviewer of listed?.values() ?? []) {
    const verdict = LISTED_VERDICT[reviewer.state];
    const key = keyOf(reviewer.who);
    if (verdict && !has(key)) tiles.push({ key, who: reviewer.who, mine: false, verdict, review: null, asked: null });
  }
  // Asked and not reviewed yet.
  const waiting = listed
    ? [...listed.values()].filter((r) => r.state === "requested").map((r) => r.who)
    : [...askedBy.values()].map((a) => a.who);
  const viewerAsked = viewer && askedBy.get(viewer.login);
  if (viewerAsked) waiting.push(viewerAsked.who);
  for (const who of waiting) {
    const key = keyOf(who);
    const asked = has(key) ? null : askedNow(key);
    if (asked !== null) tiles.push({ key, who, mine: key === viewer?.login, verdict: null, review: null, asked });
  }

  const rank = (t: ReviewerTile) => (t.review ? 0 : t.verdict ? 1 : 2);
  return tiles.toSorted((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.review && b.review) return b.review.at.localeCompare(a.review.at);
    return (b.asked ?? "").localeCompare(a.asked ?? "");
  });
}

/** How many commits came in after the one reviewed here (none when it isn't in the history). */
export function commitsAfter(history: HistoryEntry[], reviewed: string): number {
  const commits = history.filter((e) => e.kind === "commit");
  const at = commits.findIndex((c) => c.oid === reviewed);
  return at < 0 ? 0 : commits.length - at - 1;
}
