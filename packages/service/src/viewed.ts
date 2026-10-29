import { graphql, GraphqlResponseError } from "@octokit/graphql";
import type { PrRef } from "@onion-review/schema";

// Viewed files live on GitHub, per user: the checkbox on each file of a PR. onion-review reads and
// writes the same state, so progress is the same wherever it's looked at (GitHub, onion-review,
// tools that read it from GitHub). A file that changed after it was viewed counts as not viewed.

export interface ViewedFiles {
  /** The PR's files the signed-in user has marked viewed (and that haven't changed since). */
  viewed(pr: PrRef): Promise<string[]>;
  /**
   * Marks files viewed, or not viewed. With `headSha` (the commit the review covered), it refuses
   * when the PR has newer commits: their changes weren't reviewed. Returns the files GitHub refused.
   */
  setViewed(pr: PrRef, paths: string[], viewed: boolean, headSha?: string): Promise<{ failed: string[] }>;
}

/** The PR moved on since the review: marking files viewed would claim changes nobody saw. */
export class HeadMoved extends Error {}

interface FileNode {
  path: string;
  viewerViewedState: "VIEWED" | "UNVIEWED" | "DISMISSED";
}

interface FilesPage {
  repository: {
    pullRequest: {
      id: string;
      files: {
        nodes: FileNode[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } | null;
  };
}

/** The mutations for a set of files in one request, one alias per file. */
export function viewedMutation(paths: string[], viewed: boolean): { query: string; variables: Record<string, string> } {
  const name = viewed ? "markFileAsViewed" : "unmarkFileAsViewed";
  const variables: Record<string, string> = {};
  const fields = paths.map((path, i) => {
    variables[`p${i}`] = path;
    return `f${i}: ${name}(input: { pullRequestId: $id, path: $p${i} }) { clientMutationId }`;
  });
  const params = ["$id: ID!", ...paths.map((_, i) => `$p${i}: String!`)].join(", ");
  return { query: `mutation(${params}) {\n  ${fields.join("\n  ")}\n}`, variables };
}

/** Files at most this many per mutation request. */
const BATCH = 50;

export function githubViewedFiles(token: string, request: typeof graphql = graphql): ViewedFiles {
  const gql = request.defaults({ headers: { authorization: `token ${token}` } });
  const key = (pr: PrRef) => `${pr.owner}/${pr.repo}#${pr.number}`;
  // GitHub's own wording for a missing repository or PR is cryptic.
  const notFound = (pr: PrRef) => (error: unknown) => {
    if (/Could not resolve to a (Repository|PullRequest)/.test((error as Error).message)) {
      throw new Error(`${key(pr)} isn't on GitHub (or this token can't see it).`);
    }
    throw error;
  };

  /** Every file of the PR with its viewed state. */
  async function files(pr: PrRef): Promise<FileNode[]> {
    const all: FileNode[] = [];
    let after: string | null = null;
    do {
      const page: FilesPage = await gql<FilesPage>(
        `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
          repository(owner: $owner, name: $repo) {
            pullRequest(number: $number) {
              files(first: 100, after: $after) {
                nodes { path viewerViewedState }
                pageInfo { hasNextPage endCursor }
              }
            }
          }
        }`,
        { owner: pr.owner, repo: pr.repo, number: pr.number, after }
      ).catch(notFound(pr));
      const found = page.repository.pullRequest;
      if (!found) throw new Error(`${key(pr)} isn't on GitHub (or this token can't see it).`);
      all.push(...found.files.nodes);
      after = found.files.pageInfo.hasNextPage ? found.files.pageInfo.endCursor : null;
    } while (after);
    return all;
  }

  /** The PR's id for mutations and its head commit now. */
  async function head(pr: PrRef): Promise<{ id: string; headRefOid: string }> {
    const result = await gql<{ repository: { pullRequest: { id: string; headRefOid: string } | null } }>(
      `query($owner: String!, $repo: String!, $number: Int!) {
        repository(owner: $owner, name: $repo) { pullRequest(number: $number) { id headRefOid } }
      }`,
      { owner: pr.owner, repo: pr.repo, number: pr.number }
    ).catch(notFound(pr));
    if (!result.repository.pullRequest) throw new Error(`${key(pr)} isn't on GitHub (or this token can't see it).`);
    return result.repository.pullRequest;
  }

  return {
    async viewed(pr) {
      return (await files(pr)).filter((f) => f.viewerViewedState === "VIEWED").map((f) => f.path);
    },
    async setViewed(pr, paths, viewed, headSha) {
      if (paths.length === 0) return { failed: [] };
      const { id, headRefOid } = await head(pr);
      if (headSha && headRefOid !== headSha) {
        throw new HeadMoved(
          `${key(pr)} has newer commits than this review (${headRefOid.slice(0, 7)}, reviewed ${headSha.slice(0, 7)}); generate the next round to review them.`
        );
      }
      const failed: string[] = [];
      for (let i = 0; i < paths.length; i += BATCH) {
        const batch = paths.slice(i, i + BATCH);
        const { query, variables } = viewedMutation(batch, viewed);
        try {
          await gql(query, { ...variables, id });
        } catch (error) {
          // GitHub applies what it can; the errors name the files (by alias) it refused.
          if (!(error instanceof GraphqlResponseError)) throw error;
          const refused = new Set(error.errors?.map((e) => String(e.path?.[0] ?? "")));
          const named = batch.filter((_, j) => refused.has(`f${j}`));
          failed.push(...(named.length > 0 ? named : batch));
        }
      }
      return { failed };
    },
  };
}
