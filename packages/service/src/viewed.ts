import { graphql } from "@octokit/graphql";
import type { PrRef } from "@onion-review/schema";

// Viewed files live on GitHub, per user: the checkbox on each file of a PR. onion-review reads and
// writes the same state, so progress is the same wherever it's looked at (GitHub, onion-review,
// tools that read it from GitHub). A file that changed after it was viewed counts as not viewed.

export interface ViewedFiles {
  /** The PR's files the signed-in user has marked viewed (and that haven't changed since). */
  viewed(pr: PrRef): Promise<string[]>;
  /** Marks files viewed, or not viewed. */
  setViewed(pr: PrRef, paths: string[], viewed: boolean): Promise<void>;
}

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
  const ids = new Map<string, Promise<string>>();
  const key = (pr: PrRef) => `${pr.owner}/${pr.repo}#${pr.number}`;

  /** Every file of the PR with its state, and the PR's node id. */
  async function files(pr: PrRef) {
    const all: FileNode[] = [];
    let after: string | null = null;
    let id = "";
    do {
      const page: FilesPage = await gql<FilesPage>(
        `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
          repository(owner: $owner, name: $repo) {
            pullRequest(number: $number) {
              id
              files(first: 100, after: $after) {
                nodes { path viewerViewedState }
                pageInfo { hasNextPage endCursor }
              }
            }
          }
        }`,
        { owner: pr.owner, repo: pr.repo, number: pr.number, after }
      ).catch((error: unknown) => {
        // GitHub's own wording for a missing repository or PR is cryptic.
        if (/Could not resolve to a (Repository|PullRequest)/.test((error as Error).message)) {
          throw new Error(`${key(pr)} isn't on GitHub (or this token can't see it).`);
        }
        throw error;
      });
      const found = page.repository.pullRequest;
      if (!found) throw new Error(`${key(pr)} isn't on GitHub (or this token can't see it).`);
      id = found.id;
      all.push(...found.files.nodes);
      after = found.files.pageInfo.hasNextPage ? found.files.pageInfo.endCursor : null;
    } while (after);
    ids.set(key(pr), Promise.resolve(id));
    return all;
  }

  const prId = (pr: PrRef) => {
    let id = ids.get(key(pr));
    if (!id) {
      id = files(pr).then(() => ids.get(key(pr))!);
      ids.set(key(pr), id);
    }
    return id;
  };

  return {
    async viewed(pr) {
      return (await files(pr)).filter((f) => f.viewerViewedState === "VIEWED").map((f) => f.path);
    },
    async setViewed(pr, paths, viewed) {
      if (paths.length === 0) return;
      const id = await prId(pr);
      for (let i = 0; i < paths.length; i += BATCH) {
        const { query, variables } = viewedMutation(paths.slice(i, i + BATCH), viewed);
        await gql(query, { ...variables, id });
      }
    },
  };
}
