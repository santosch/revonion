import { Octokit } from "@octokit/rest";
import type { PrRef } from "@onion-review/schema";

// The PRs a reviewer would want to start a review for: those that ask for their review, and
// their own open ones.

export interface PrListing extends PrRef {
  title: string;
  url: string;
  author: string;
  isDraft: boolean;
  updatedAt: string;
}

export interface PrLists {
  reviewRequested: PrListing[];
  mine: PrListing[];
}

export interface PrFinder {
  lists(): Promise<PrLists>;
}

export function githubPrFinder(token: string): PrFinder {
  const octokit = new Octokit({ auth: token, userAgent: "onion-review" });
  const search = async (q: string): Promise<PrListing[]> => {
    const { data } = await octokit.search.issuesAndPullRequests({ q, sort: "updated", order: "desc", per_page: 30 });
    return data.items.flatMap((item) => {
      const match = /repos\/([^/]+)\/([^/]+)$/.exec(item.repository_url);
      if (!match) return [];
      return [
        {
          owner: match[1]!,
          repo: match[2]!,
          number: item.number,
          title: item.title,
          url: item.html_url,
          author: item.user?.login ?? "unknown",
          isDraft: item.draft ?? false,
          updatedAt: item.updated_at,
        },
      ];
    });
  };
  return {
    async lists() {
      const [reviewRequested, mine] = await Promise.all([
        search("is:pr is:open archived:false review-requested:@me"),
        search("is:pr is:open archived:false author:@me"),
      ]);
      return { reviewRequested, mine };
    },
  };
}
