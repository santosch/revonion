import { graphql } from "@octokit/graphql";
import type { Person, PrListing, PrLists, Reviewer, ReviewerState } from "@revonion/schema";

// The PRs a reviewer would want to start a review for: those that ask for their review, and their
// own open ones, with what a list shows about them. One GraphQL search per list and page.

export interface PrFinder {
  lists(): Promise<PrLists>;
}

/** PRs per page, and pages at most per list. */
const PAGE = 50;
const MAX_PAGES = 4;

type Actor = { __typename?: string; login?: string; avatarUrl?: string; name?: string; slug?: string } | null;

interface PrNode {
  number?: number;
  title: string;
  url: string;
  isDraft: boolean;
  createdAt: string;
  updatedAt: string;
  headRefOid: string;
  changedFiles: number;
  additions: number;
  deletions: number;
  mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  author: Actor;
  repository: { name: string; owner: { login: string } };
  reviewRequests: { nodes: ({ requestedReviewer: Actor } | null)[] } | null;
  latestReviews: { nodes: ({ state: string; author: Actor } | null)[] } | null;
  commits: { nodes: ({ commit: { statusCheckRollup: { state: string } | null } } | null)[] };
  timelineItems: { nodes: ({ createdAt?: string; requestedReviewer?: Actor } | null)[] };
}

interface SearchResult {
  viewer: { login: string; name: string | null; avatarUrl: string };
  search: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: (PrNode | Record<string, never> | null)[];
  };
}

const ACTOR = "__typename ... on User { login avatarUrl } ... on Bot { login avatarUrl } ... on Team { name slug }";

const SEARCH = `query($q: String!, $after: String) {
  viewer { login name avatarUrl }
  search(query: $q, type: ISSUE, first: ${PAGE}, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number title url isDraft createdAt updatedAt headRefOid
        changedFiles additions deletions mergeable
        author { login avatarUrl }
        repository { name owner { login } }
        reviewRequests(first: 20) { nodes { requestedReviewer { ${ACTOR} } } }
        latestReviews(first: 20) { nodes { state author { login avatarUrl } } }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
        timelineItems(itemTypes: [REVIEW_REQUESTED_EVENT], last: 20) {
          nodes { ... on ReviewRequestedEvent { createdAt requestedReviewer { ${ACTOR} } } }
        }
      }
    }
  }
}`;

const person = (actor: Actor): Person | null =>
  actor?.login ? { login: actor.login, avatarUrl: actor.avatarUrl ?? "" } : null;

const REVIEW_STATE: Record<string, ReviewerState> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes-requested",
  COMMENTED: "commented",
  DISMISSED: "dismissed",
};

/** Who reviews the PR: those asked (again) wait for their turn; the others stand by their latest review. */
export function reviewersOf(node: Pick<PrNode, "reviewRequests" | "latestReviews" | "author">): Reviewer[] {
  const reviewers = new Map<string, Reviewer>();
  for (const review of node.latestReviews?.nodes ?? []) {
    const who = person(review?.author ?? null);
    const state = REVIEW_STATE[review?.state ?? ""];
    if (who && state && who.login !== node.author?.login) reviewers.set(who.login, { who, state });
  }
  for (const request of node.reviewRequests?.nodes ?? []) {
    const actor = request?.requestedReviewer ?? null;
    const who = person(actor) ?? (actor?.name ? { team: actor.name } : null);
    if (!who) continue;
    reviewers.set("login" in who ? who.login : `team:${who.team}`, { who, state: "requested" });
  }
  return [...reviewers.values()];
}

const CHECKS: Record<string, PrListing["checks"]> = {
  SUCCESS: "success",
  FAILURE: "failure",
  ERROR: "failure",
  PENDING: "pending",
  EXPECTED: "pending",
};

export function listingOf(node: PrNode, viewer: string): PrListing {
  const requestedAt = node.timelineItems.nodes
    .filter((event) => event?.requestedReviewer?.login === viewer)
    .at(-1)?.createdAt;
  const rollup = node.commits.nodes[0]?.commit.statusCheckRollup?.state;
  return {
    owner: node.repository.owner.login,
    repo: node.repository.name,
    number: node.number!,
    title: node.title,
    url: node.url,
    author: person(node.author) ?? { login: "ghost", avatarUrl: "" },
    isDraft: node.isDraft,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    headSha: node.headRefOid,
    changedFiles: node.changedFiles,
    additions: node.additions,
    deletions: node.deletions,
    mergeable:
      node.mergeable === "MERGEABLE" ? "mergeable" : node.mergeable === "CONFLICTING" ? "conflicting" : "unknown",
    checks: rollup ? (CHECKS[rollup] ?? null) : null,
    // The viewer knows whether they reviewed; the others are what's news.
    reviewers: reviewersOf(node).filter((r) => !("login" in r.who) || r.who.login !== viewer),
    ...(requestedAt ? { reviewRequestedAt: requestedAt } : {}),
  };
}

export function githubPrFinder(token: string, request: typeof graphql = graphql): PrFinder {
  const gql = request.defaults({ headers: { authorization: `token ${token}` } });

  /** Every open PR the query finds (up to MAX_PAGES pages), and who is asking. */
  const search = async (q: string) => {
    const found: PrNode[] = [];
    let viewer: SearchResult["viewer"] | undefined;
    let after: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const result: SearchResult = await gql<SearchResult>(SEARCH, {
        q: `is:pr is:open archived:false sort:updated-desc ${q}`,
        after,
      });
      viewer = result.viewer;
      found.push(
        ...result.search.nodes.filter((n): n is PrNode => n !== null && "number" in n && n.number !== undefined)
      );
      if (!result.search.pageInfo.hasNextPage) break;
      after = result.search.pageInfo.endCursor;
    }
    return { viewer: viewer!, found };
  };

  return {
    async lists() {
      const [requested, mine] = await Promise.all([search("review-requested:@me"), search("author:@me")]);
      const { viewer } = requested;
      return {
        viewer: { login: viewer.login, avatarUrl: viewer.avatarUrl, ...(viewer.name ? { name: viewer.name } : {}) },
        reviewRequested: requested.found.map((node) => listingOf(node, viewer.login)),
        mine: mine.found.map((node) => listingOf(node, viewer.login)),
      };
    },
  };
}
