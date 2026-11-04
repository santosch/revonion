import { GraphqlResponseError, type graphql } from "@octokit/graphql";
import type { PrRef } from "@revonion/schema";
import { BATCH, githubGraphql, prName } from "./github-graphql.ts";

// Viewed files live on GitHub, per user: the checkbox on each file of a PR. revonion reads and
// writes the same state, so progress is the same wherever it's looked at (GitHub, revonion,
// tools that read it from GitHub). A file that changed after it was viewed counts as not viewed.
// When the PR has newer commits than the review, only files whose content is still the same as at
// the reviewed commit are ticked.

export interface ViewedFiles {
  /** The PR's files the signed-in user has marked viewed (and that haven't changed since). */
  viewed(pr: PrRef): Promise<string[]>;
  /**
   * Marks files viewed, or not viewed. With `headSha` (the commit the review covered), files that
   * changed since are left alone (`changed`): their changes weren't reviewed.
   */
  setViewed(pr: PrRef, paths: string[], viewed: boolean, headSha?: string): Promise<ViewedResult>;
}

export interface ViewedResult {
  /** Files GitHub refused. */
  failed: string[];
  /** Files left alone because their content changed after the reviewed commit. */
  changed: string[];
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

export function githubViewedFiles(token: string, client?: typeof graphql): ViewedFiles {
  const github = githubGraphql(token, client);

  /** Every file of the PR with its viewed state. */
  async function files(pr: PrRef): Promise<FileNode[]> {
    const all: FileNode[] = [];
    let after: string | null = null;
    do {
      const page: FilesPage = await github.query<FilesPage>(
        pr,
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
        { after }
      );
      const found = page.repository.pullRequest;
      if (!found) throw new Error(`${prName(pr)} isn't on GitHub (or this token can't see it).`);
      all.push(...found.files.nodes);
      after = found.files.pageInfo.hasNextPage ? found.files.pageInfo.endCursor : null;
    } while (after);
    return all;
  }

  return {
    async viewed(pr) {
      return (await files(pr)).filter((f) => f.viewerViewedState === "VIEWED").map((f) => f.path);
    },
    async setViewed(pr, paths, viewed, headSha) {
      if (paths.length === 0) return { failed: [], changed: [] };
      const { id, headRefOid } = await github.pullRequest(pr);
      const differ =
        headSha && headRefOid !== headSha
          ? await github.blobsDiffer(
              pr,
              paths.map((path) => ({ from: headSha, to: headRefOid, path }))
            )
          : [];
      const changed = paths.filter((_, i) => differ[i]);
      const unchanged = paths.filter((_, i) => !differ[i]);
      const failed: string[] = [];
      for (let i = 0; i < unchanged.length; i += BATCH) {
        const batch = unchanged.slice(i, i + BATCH);
        const { query, variables } = viewedMutation(batch, viewed);
        try {
          await github.request(query, { ...variables, id });
        } catch (error) {
          // GitHub applies what it can; the errors name the files (by alias) it refused.
          if (!(error instanceof GraphqlResponseError)) throw error;
          const refused = new Set(error.errors?.map((e) => String(e.path?.[0] ?? "")));
          const named = batch.filter((_, j) => refused.has(`f${j}`));
          failed.push(...(named.length > 0 ? named : batch));
        }
      }
      return { failed, changed };
    },
  };
}
