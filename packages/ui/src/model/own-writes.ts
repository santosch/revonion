import type { GitHubPost, GitHubReview, HistoryEntry, Person, ReviewEvent, ReviewVerdict } from "@revonion/schema";

// GitHub's reads lag a moment behind its writes: right after submitting, the PR's conversation and
// history can still be without the review. What this front end wrote shows at once, and stays
// until a read of GitHub has it. Posts and reviews are known by their page (`url`), which GitHub
// gives at once; edits by the review's id.

export type ReviewEntry = Extract<HistoryEntry, { kind: "review" }>;

export interface OwnWrites {
  /** Comments on the PR and submitted reviews, as its conversation shows them. */
  posts: GitHubPost[];
  /** Submitted reviews, as its history shows them. */
  reviews: ReviewEntry[];
  /** New text for submitted reviews, by their id. */
  edits: ReadonlyMap<string, string>;
}

export const NO_WRITES: OwnWrites = { posts: [], reviews: [], edits: new Map() };

const VERDICT: Record<ReviewEvent, ReviewVerdict> = {
  APPROVE: "APPROVED",
  REQUEST_CHANGES: "CHANGES_REQUESTED",
  COMMENT: "COMMENTED",
};

/**
 * A review just submitted, as GitHub will show it: in the conversation (unless it only carried
 * comments on code) and in the history. Its id
 * is empty when the host didn't give it; its text can be edited once a read of GitHub has it.
 */
export function submittedReview(submitted: {
  id: string | undefined;
  url: string;
  event: ReviewEvent;
  body: string;
  viewer: Person;
  commit: string;
  comments: number;
  at: Date;
}): { post: GitHubPost | null; entry: ReviewEntry } {
  const { url, body, viewer, commit, comments } = submitted;
  const id = submitted.id ?? "";
  const verdict = VERDICT[submitted.event];
  const at = submitted.at.toISOString();
  return {
    // As the conversation shows reviews: one that only carried comments on code isn't in it.
    post:
      verdict === "COMMENTED" && !body.trim()
        ? null
        : {
            kind: "review",
            id: id || url,
            author: { ...viewer, bot: false },
            body,
            createdAt: at,
            url,
            mine: true,
            verdict,
          },
    entry: { kind: "review", id, author: viewer, mine: true, verdict, at, url, commit, comments, body },
  };
}

/** The review as GitHub has it, with what of the writes made here it doesn't have yet. */
export function withOwnWrites(review: GitHubReview, own: OwnWrites): GitHubReview {
  const conversation = review.conversation ?? [];
  const history = review.history ?? [];
  const posted = new Set(conversation.map((post) => post.url));
  const listed = new Set(history.flatMap((entry) => (entry.kind === "review" ? [entry.url] : [])));
  const edited = <T extends { kind: string; id: string; body: string }>(item: T): T => {
    const body = item.kind === "review" ? own.edits.get(item.id) : undefined;
    return body === undefined ? item : { ...item, body };
  };
  const posts = own.posts.filter((post) => !posted.has(post.url));
  const reviews = own.reviews.filter((entry) => !listed.has(entry.url));
  return {
    ...review,
    ...((review.conversation || posts.length > 0) && { conversation: [...conversation, ...posts].map(edited) }),
    ...((review.history || reviews.length > 0) && {
      history: [...history, ...reviews].map((entry) => (entry.kind === "review" ? edited(entry) : entry)),
    }),
  };
}

/** What of the writes made here a fresh read of GitHub doesn't show yet: the rest it has. */
export function stillOwn(own: OwnWrites, loaded: GitHubReview): OwnWrites {
  const conversation = loaded.conversation ?? [];
  const reviews = (loaded.history ?? []).flatMap((entry) => (entry.kind === "review" ? [entry] : []));
  const posted = new Set(conversation.map((post) => post.url));
  const listed = new Set(reviews.map((entry) => entry.url));
  const bodies = new Map<string, string>();
  for (const item of [...conversation.filter((post) => post.kind === "review"), ...reviews])
    bodies.set(item.id, item.body);
  return {
    posts: own.posts.filter((post) => !posted.has(post.url)),
    reviews: own.reviews.filter((entry) => !listed.has(entry.url)),
    edits: new Map([...own.edits].filter(([id, body]) => bodies.get(id) !== body)),
  };
}
