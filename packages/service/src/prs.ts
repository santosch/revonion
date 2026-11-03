import { graphql } from "@octokit/graphql";
import type { PrListing, PrLists } from "@onion-review/schema";

// The PRs a reviewer would want to start a review for: those that ask for their review, and
// their own open ones.

export interface PrFinder {
  lists(): Promise<PrLists>;
}

interface SearchResult {
  search: {
    nodes: ({
      number?: number;
      title: string;
      url: string;
      isDraft: boolean;
      updatedAt: string;
      headRefOid: string;
      author: { login: string } | null;
      repository: { name: string; owner: { login: string } };
    } | null)[];
  };
}

const SEARCH = `query($q: String!) {
  search(query: $q, type: ISSUE, first: 30) {
    nodes {
      ... on PullRequest {
        number title url isDraft updatedAt headRefOid
        author { login }
        repository { name owner { login } }
      }
    }
  }
}`;

export function githubPrFinder(token: string, request: typeof graphql = graphql): PrFinder {
  const gql = request.defaults({ headers: { authorization: `token ${token}` } });
  const search = async (q: string): Promise<PrListing[]> => {
    const { search: found } = await gql<SearchResult>(SEARCH, {
      q: `is:pr is:open archived:false sort:updated-desc ${q}`,
    });
    return found.nodes.flatMap((node) =>
      node?.number === undefined
        ? []
        : [
            {
              owner: node.repository.owner.login,
              repo: node.repository.name,
              number: node.number,
              title: node.title,
              url: node.url,
              author: node.author?.login ?? "ghost",
              isDraft: node.isDraft,
              updatedAt: node.updatedAt,
              headSha: node.headRefOid,
            },
          ]
    );
  };
  return {
    async lists() {
      const [reviewRequested, mine] = await Promise.all([search("review-requested:@me"), search("author:@me")]);
      return { reviewRequested, mine };
    },
  };
}
