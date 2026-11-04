import { graphql } from "@octokit/graphql";
import type { PrRef } from "@revonion/schema";

// What every GitHub GraphQL client of the service needs: requests with the token, a readable
// error for a PR that isn't there, the PR's node, and which files changed between two commits.

/** Lookups per request when many are batched into one (as aliases). */
export const BATCH = 50;

export const prName = (pr: PrRef) => `${pr.owner}/${pr.repo}#${pr.number}`;

const missing = (pr: PrRef) => new Error(`${prName(pr)} isn't on GitHub (or this token can't see it).`);

export interface GitHubGraphql {
  /** A GraphQL request with the token; a PR or repository that isn't there gets a readable error. */
  query<T>(pr: PrRef, query: string, variables?: Record<string, unknown>): Promise<T>;
  /** A mutation or a query that isn't about one PR. */
  request<T>(query: string, variables?: Record<string, unknown>): Promise<T>;
  /** The PR's node id (for mutations) and its head commit now. */
  pullRequest(pr: PrRef): Promise<{ id: string; headRefOid: string }>;
  /**
   * For each file, whether its content differs between two commits, by blob id; a file missing
   * at both counts as the same.
   */
  blobsDiffer(pr: PrRef, files: { from: string; to: string; path: string }[]): Promise<boolean[]>;
}

export function githubGraphql(token: string, client: typeof graphql = graphql): GitHubGraphql {
  const gql = client.defaults({ headers: { authorization: `token ${token}` } });
  /** Whether a file differs between two commits, by repository, commits and path. */
  const known = new Map<string, boolean>();

  const query = async <T>(pr: PrRef, text: string, variables: Record<string, unknown> = {}) => {
    try {
      return await gql<T>(text, { owner: pr.owner, repo: pr.repo, number: pr.number, ...variables });
    } catch (error) {
      // GitHub's own wording for a missing repository or PR is cryptic.
      if (/Could not resolve to a (Repository|PullRequest)/.test((error as Error).message)) throw missing(pr);
      throw error;
    }
  };

  return {
    query,
    request: (text, variables) => gql(text, variables),

    async pullRequest(pr) {
      const result = await query<{ repository: { pullRequest: { id: string; headRefOid: string } | null } }>(
        pr,
        `query($owner: String!, $repo: String!, $number: Int!) {
          repository(owner: $owner, name: $repo) { pullRequest(number: $number) { id headRefOid } }
        }`
      );
      if (!result.repository.pullRequest) throw missing(pr);
      return result.repository.pullRequest;
    },

    async blobsDiffer(pr, files) {
      // Commits never change: what's known about a file at two commits stays true.
      const key = (f: { from: string; to: string; path: string }) =>
        `${pr.owner}/${pr.repo}\u0000${f.from}\u0000${f.to}\u0000${f.path}`;
      const unknown = files.filter((f) => !known.has(key(f)));
      for (let i = 0; i < unknown.length; i += BATCH) {
        const batch = unknown.slice(i, i + BATCH);
        const variables: Record<string, string> = {};
        const fields = batch.flatMap(({ from, to, path }, j) => {
          variables[`a${j}`] = `${from}:${path}`;
          variables[`b${j}`] = `${to}:${path}`;
          return [`a${j}: object(expression: $a${j}) { oid }`, `b${j}: object(expression: $b${j}) { oid }`];
        });
        const params = ["$owner: String!", "$repo: String!", ...Object.keys(variables).map((v) => `$${v}: String!`)];
        const result = await query<{ repository: Record<string, { oid: string } | null> }>(
          pr,
          `query(${params.join(", ")}) {\n  repository(owner: $owner, name: $repo) {\n    ${fields.join("\n    ")}\n  }\n}`,
          variables
        );
        const oid = (alias: string) => result.repository[alias]?.oid ?? null;
        batch.forEach((f, j) => known.set(key(f), oid(`a${j}`) !== oid(`b${j}`)));
      }
      return files.map((f) => known.get(key(f))!);
    },
  };
}
