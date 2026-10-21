import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { graphql } from "@octokit/graphql";
import { Octokit } from "@octokit/rest";
import type { Evidence, PullRequest, Visual } from "@onion-review/schema";

/** What the engine needs from GitHub. Tests use a fake; `octokitSource` is the real one. */
export interface GitHubSource {
  pullRequest(owner: string, repo: string, number: number): Promise<PullRequest>;
  /** The open PR whose head is this branch, if any. */
  pullRequestForBranch(owner: string, repo: string, branch: string): Promise<number | null>;
  /** CI check runs and commit statuses for a commit. */
  checks(owner: string, repo: string, sha: string): Promise<Evidence[]>;
}

/** owner/repo from an origin URL (https or ssh). */
export function parseRemote(url: string): { owner: string; repo: string } | null {
  const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim());
  return match ? { owner: match[1]!, repo: match[2]! } : null;
}

/**
 * A GitHub token: GITHUB_TOKEN or GH_TOKEN (CI), else the GitHub CLI's (`gh auth token`).
 */
export async function resolveToken(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const fromEnv = env.GITHUB_TOKEN ?? env.GH_TOKEN;
  if (fromEnv) return fromEnv;
  try {
    const { stdout } = await promisify(execFile)("gh", ["auth", "token"], { encoding: "utf8" });
    if (stdout.trim()) return stdout.trim();
  } catch {
    // fall through to the explanation below
  }
  throw new Error("No GitHub token. Set GITHUB_TOKEN, or sign in with the GitHub CLI: gh auth login");
}

const IMAGE_MARKDOWN = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g;
const IMAGE_HTML = /<img\b[^>]*>/gi;
const ATTRIBUTE = (name: string) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, "i");

/** Screenshots in a PR description: Markdown images and <img> tags with web URLs. */
export function screenshotsFrom(body: string): Extract<Visual, { kind: "screenshot" }>[] {
  const found: { url: string; alt: string }[] = [];
  for (const match of body.matchAll(IMAGE_MARKDOWN)) found.push({ alt: match[1] ?? "", url: match[2]! });
  for (const match of body.matchAll(IMAGE_HTML)) {
    const url = ATTRIBUTE("src").exec(match[0])?.[1];
    if (url && /^https?:\/\//.test(url)) found.push({ url, alt: ATTRIBUTE("alt").exec(match[0])?.[1] ?? "" });
  }
  const unique = found.filter((f, i) => found.findIndex((other) => other.url === f.url) === i);
  return unique.map((f, i) => ({ kind: "screenshot", id: `screenshot-${i + 1}`, url: f.url, alt: f.alt }));
}

type CheckRun = {
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string | null;
  output: { title: string | null; summary: string | null };
};

/** A check run as evidence: success passes; failure, timeout and cancel fail; skips are neutral. */
export function evidenceFromCheckRun(run: CheckRun, index: number): Evidence {
  const status: Evidence["status"] =
    run.status !== "completed"
      ? "pending"
      : run.conclusion === "success"
        ? "pass"
        : run.conclusion &&
            ["failure", "timed_out", "cancelled", "action_required", "startup_failure"].includes(run.conclusion)
          ? "fail"
          : "neutral";
  return {
    id: `check-${index + 1}`,
    kind: "ci-check",
    title: run.name,
    status,
    ...(run.output.title ? { summary: run.output.title } : {}),
    ...(run.html_url ? { url: run.html_url } : {}),
    groupIds: [],
  };
}

type CommitStatus = { context: string; state: string; description: string | null; target_url: string | null };

export function evidenceFromStatus(status: CommitStatus, index: number): Evidence {
  const state: Evidence["status"] =
    status.state === "success"
      ? "pass"
      : status.state === "pending"
        ? "pending"
        : status.state === "failure" || status.state === "error"
          ? "fail"
          : "neutral";
  return {
    id: `status-${index + 1}`,
    kind: "ci-check",
    title: status.context,
    status: state,
    ...(status.description ? { summary: status.description } : {}),
    ...(status.target_url && /^https?:\/\//.test(status.target_url) ? { url: status.target_url } : {}),
    groupIds: [],
  };
}

interface LinkedIssuesResult {
  repository: {
    pullRequest: { closingIssuesReferences: { nodes: { number: number; title: string; url: string }[] } } | null;
  };
}

export function octokitSource(token: string): GitHubSource {
  const octokit = new Octokit({ auth: token, userAgent: "onion-review" });
  const gql = graphql.defaults({ headers: { authorization: `token ${token}` } });

  return {
    async pullRequest(owner, repo, number) {
      const { data: pr } = await octokit.pulls.get({ owner, repo, pull_number: number });
      const linked = await gql<LinkedIssuesResult>(
        `query($owner: String!, $repo: String!, $number: Int!) {
          repository(owner: $owner, name: $repo) {
            pullRequest(number: $number) { closingIssuesReferences(first: 10) { nodes { number title url } } }
          }
        }`,
        { owner, repo, number }
      );
      return {
        owner,
        repo,
        number,
        url: pr.html_url,
        title: pr.title,
        body: pr.body ?? "",
        author: pr.user?.login ?? "unknown",
        isDraft: pr.draft ?? false,
        baseRef: pr.base.ref,
        headRef: pr.head.ref,
        baseSha: pr.base.sha,
        headSha: pr.head.sha,
        labels: pr.labels.map((l) => l.name),
        linkedIssues: linked.repository.pullRequest?.closingIssuesReferences.nodes ?? [],
      };
    },

    async pullRequestForBranch(owner, repo, branch) {
      const { data } = await octokit.pulls.list({
        owner,
        repo,
        head: `${owner}:${branch}`,
        state: "open",
        per_page: 1,
      });
      return data[0]?.number ?? null;
    },

    async checks(owner, repo, sha) {
      const [runs, statuses] = await Promise.all([
        octokit.paginate(octokit.checks.listForRef, { owner, repo, ref: sha, per_page: 100 }),
        octokit.repos.getCombinedStatusForRef({ owner, repo, ref: sha }),
      ]);
      return [
        ...runs.map((run, i) => evidenceFromCheckRun(run, i)),
        ...statuses.data.statuses.map((status, i) => evidenceFromStatus(status, i)),
      ];
    },
  };
}
