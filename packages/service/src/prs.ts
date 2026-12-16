import { graphql } from "@octokit/graphql";
import type { Person, PrListing, PrLists, PrRef, Profile, Reviewer, ReviewerState } from "@revonion/schema";
import { BATCH, prName } from "./github-graphql.ts";

// The PRs a reviewer would want to start a review for: those that ask for their review, and their
// own open ones, with what a list shows about them. One GraphQL search per list and page.

export interface PrFinder {
  /** The lists, and the PRs `others` names that are in neither (the PRs of other reviews). */
  lists(others?: PrRef[]): Promise<PrLists>;
  /** One PR, open or not, as the lists show it; null where GitHub has none (or none in reach). */
  find?(pr: PrRef): Promise<PrListing | null>;
  /** Who is signed in. */
  viewer?(): Promise<NonNullable<Profile["github"]>>;
}

/** PRs per page, and pages at most per list. */
const PAGE = 50;
const MAX_PAGES = 4;

type Actor = { __typename?: string; login?: string; avatarUrl?: string; name?: string; slug?: string } | null;

export interface PrNode {
  number?: number;
  title: string;
  url: string;
  isDraft: boolean;
  createdAt: string;
  updatedAt: string;
  headRefOid: string;
  state?: "OPEN" | "MERGED" | "CLOSED";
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

/** What a list shows about a PR. */
export const PR_FIELDS = `
  number title url isDraft createdAt updatedAt headRefOid state
  changedFiles additions deletions mergeable
  author { login avatarUrl }
  repository { name owner { login } }
  reviewRequests(first: 20) { nodes { requestedReviewer { ${ACTOR} } } }
  latestReviews(first: 20) { nodes { state author { login avatarUrl } } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
  timelineItems(itemTypes: [REVIEW_REQUESTED_EVENT], last: 20) {
    nodes { ... on ReviewRequestedEvent { createdAt requestedReviewer { ${ACTOR} } } }
  }`;

const SEARCH = `query($q: String!, $after: String) {
  viewer { login name avatarUrl }
  search(query: $q, type: ISSUE, first: ${PAGE}, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { ${PR_FIELDS} } }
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
    ...(node.state ? { state: node.state === "MERGED" ? "merged" : node.state === "CLOSED" ? "closed" : "open" } : {}),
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

  /** These PRs, open or not, as far as GitHub shows them: a batch of lookups per request. */
  const byNumber = async (prs: PrRef[]) => {
    const found: PrNode[] = [];
    for (let start = 0; start < prs.length; start += BATCH) {
      const batch = prs.slice(start, start + BATCH);
      const params = batch.map((_, i) => `$o${i}: String!, $r${i}: String!, $n${i}: Int!`).join(", ");
      const fields = batch
        .map(
          (_, i) => `p${i}: repository(owner: $o${i}, name: $r${i}) { pullRequest(number: $n${i}) { ${PR_FIELDS} } }`
        )
        .join("\n");
      const variables: Record<string, string | number> = {};
      batch.forEach((pr, i) => {
        variables[`o${i}`] = pr.owner;
        variables[`r${i}`] = pr.repo;
        variables[`n${i}`] = pr.number;
      });
      type Answer = Record<string, { pullRequest: PrNode | null } | null>;
      // A repository that's gone or out of reach fails its part only; the rest still answers.
      const result = await gql<Answer>(`query(${params}) { ${fields} }`, variables).catch(
        (error: { data?: Answer }) => {
          if (error.data) return error.data;
          throw error;
        }
      );
      batch.forEach((_, i) => {
        const node = result[`p${i}`]?.pullRequest;
        if (node) found.push(node);
      });
    }
    return found;
  };

  return {
    async lists(others = []) {
      const [requested, mine] = await Promise.all([search("review-requested:@me"), search("author:@me")]);
      const { viewer } = requested;
      const listed = new Set(
        [...requested.found, ...mine.found].map((node) =>
          prName({ owner: node.repository.owner.login, repo: node.repository.name, number: node.number! })
        )
      );
      const rest = others.filter(
        (pr, i) => !listed.has(prName(pr)) && others.findIndex((o) => prName(o) === prName(pr)) === i
      );
      return {
        viewer: { login: viewer.login, avatarUrl: viewer.avatarUrl, ...(viewer.name ? { name: viewer.name } : {}) },
        reviewRequested: requested.found.map((node) => listingOf(node, viewer.login)),
        mine: mine.found.map((node) => listingOf(node, viewer.login)),
        others: (await byNumber(rest)).map((node) => listingOf(node, viewer.login)),
      };
    },

    async find(pr) {
      type Answer = { viewer: { login: string }; repository: { pullRequest: PrNode | null } | null };
      // A repository that's gone or out of reach answers with nothing for it, not a failure.
      const result = await gql<Answer>(
        `query($o: String!, $r: String!, $n: Int!) {
          viewer { login }
          repository(owner: $o, name: $r) { pullRequest(number: $n) { ${PR_FIELDS} } }
        }`,
        { o: pr.owner, r: pr.repo, n: pr.number }
      ).catch((error: { data?: Answer }) => {
        if (error.data?.viewer) return error.data;
        throw error;
      });
      const node = result.repository?.pullRequest;
      return node ? listingOf(node, result.viewer.login) : null;
    },

    async viewer() {
      const result = await gql<{ viewer: { login: string; name: string | null; avatarUrl: string; url: string } }>(
        "query { viewer { login name avatarUrl url } }"
      );
      return result.viewer;
    },
  };
}
