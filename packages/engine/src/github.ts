import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { graphql } from "@octokit/graphql";
import { Octokit } from "@octokit/rest";
import type { Evidence, PullRequest, TokenSource, Visual } from "@revonion/schema";

/** What the engine needs from GitHub. Tests use a fake; `octokitSource` is the real one. */
export interface GitHubSource {
  pullRequest(owner: string, repo: string, number: number): Promise<PullRequest>;
  /** The open PR whose head is this branch, if any. */
  pullRequestForBranch(owner: string, repo: string, branch: string): Promise<number | null>;
  /** CI check runs and commit statuses for a commit. */
  checks(owner: string, repo: string, sha: string): Promise<Evidence[]>;
  /**
   * Downloads images of a PR's description (by their URLs in it); images that couldn't be
   * downloaded are missing from the result.
   */
  images?(owner: string, repo: string, number: number, urls: string[]): Promise<Map<string, ImageFile>>;
  /** The PR's conversations on lines of its code, for checking whether feedback was addressed. */
  reviewThreads?(owner: string, repo: string, number: number): Promise<ReviewThread[]>;
}

/** A conversation on lines of a PR's code, as it was written. */
export interface ReviewThread {
  id: string;
  url: string;
  path: string;
  /** The lines it was written on, in the commit it was written on. */
  side: "old" | "new";
  startLine: number;
  endLine: number;
  commit: string;
  resolved: boolean;
  /** Its lines changed since it was written. */
  outdated: boolean;
  comments: { author: string; body: string; createdAt: string }[];
}

interface ThreadsPage {
  repository: {
    pullRequest: {
      reviewThreads: {
        nodes: {
          id: string;
          path: string;
          originalLine: number | null;
          originalStartLine: number | null;
          diffSide: "LEFT" | "RIGHT";
          subjectType: "LINE" | "FILE";
          isResolved: boolean;
          isOutdated: boolean;
          comments: {
            nodes: {
              url: string;
              body: string;
              createdAt: string;
              author: { login: string } | null;
              originalCommit: { oid: string } | null;
            }[];
          };
        }[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } | null;
  };
}

export interface ImageFile {
  type: string;
  data: Uint8Array;
}

/** owner/repo from an origin URL (https or ssh). */
export function parseRemote(url: string): { owner: string; repo: string } | null {
  const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim());
  return match ? { owner: match[1]!, repo: match[2]! } : null;
}

/** Where `resolveToken` takes the GitHub token from. */
export function tokenSource(env: NodeJS.ProcessEnv = process.env): TokenSource {
  return env.GITHUB_TOKEN ? "GITHUB_TOKEN" : env.GH_TOKEN ? "GH_TOKEN" : "gh";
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

const decodeEntities = (text: string) =>
  text.replace(
    /&(amp|quot|#39|lt|gt);/g,
    (_, name: string) => ({ "amp": "&", "quot": '"', "#39": "'", "lt": "<", "gt": ">" })[name]!
  );

/**
 * Where GitHub serves the description's images: in the rendered description, images attached to a
 * private repository's PR have short-lived signed links (the plain links only work in a browser
 * signed in to GitHub), and outside images go through GitHub's proxy. Only images GitHub rendered
 * are downloaded (from GitHub's hosts): an image link GitHub didn't render (in an HTML comment or
 * a code block) isn't fetched, so the description can't point the generating machine anywhere else.
 */
export function imageLinks(html: string, urls: readonly string[]): Map<string, string> {
  const images = [...html.matchAll(IMAGE_HTML)].map((match) => ({
    src: decodeEntities(ATTRIBUTE("src").exec(match[0])?.[1] ?? ""),
    canonical: decodeEntities(ATTRIBUTE("data-canonical-src").exec(match[0])?.[1] ?? ""),
  }));
  return new Map(
    urls
      .map((url) => {
        // An attachment's id (a UUID) is the last part of its link, and part of the signed one.
        const id = new URL(url).pathname.split("/").at(-1) ?? "";
        const found = images.find(
          (image) => image.canonical === url || image.src === url || (id.length >= 16 && image.src.includes(id))
        );
        return found?.src && GITHUB_IMAGE_HOST.test(new URL(found.src).hostname) ? [[url, found.src] as const] : [];
      })
      .flat()
  );
}

/** Where GitHub serves a rendered description's images. */
const GITHUB_IMAGE_HOST = /^(private-user-images|user-images|camo|avatars)\.githubusercontent\.com$|^github\.com$/;

/** Images per review at most, and their total size. */
const MAX_IMAGES = 12;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

const IMAGE_TYPE = /^image\/(png|jpeg|gif|webp|svg\+xml)$/;
/** Images larger than this aren't embedded (a review stays small enough to open quickly). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Downloads an image, or null if it isn't one (or is too big). No credentials go along. */
async function download(url: string): Promise<ImageFile | null> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!response.ok || !response.body || !IMAGE_TYPE.test(type)) return null;
  if (Number(response.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) return null;
  // Read only as far as the limit, whatever the server says about the size.
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_IMAGE_BYTES) return null;
    chunks.push(chunk);
  }
  const data = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    data.set(chunk, at);
    at += chunk.byteLength;
  }
  return { type, data };
}

type Screenshot = Extract<Visual, { kind: "screenshot" }>;

/**
 * The screenshots with their images embedded (as data URLs), so they show without a GitHub sign-in
 * and without network; `missing` counts those that stay links.
 */
export async function embedScreenshots(
  screenshots: Screenshot[],
  github: GitHubSource,
  pr: { owner: string; repo: string; number: number }
): Promise<{ screenshots: Screenshot[]; missing: number }> {
  if (screenshots.length === 0 || !github.images) return { screenshots, missing: 0 };
  const files = await github.images(
    pr.owner,
    pr.repo,
    pr.number,
    screenshots.map((s) => s.url)
  );
  const embedded = screenshots.map((screenshot): Screenshot => {
    const file = files.get(screenshot.url);
    return file
      ? {
          ...screenshot,
          url: `data:${file.type};base64,${Buffer.from(file.data).toString("base64")}`,
          source: screenshot.url,
        }
      : screenshot;
  });
  return { screenshots: embedded, missing: screenshots.length - files.size };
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
  const octokit = new Octokit({ auth: token, userAgent: "revonion" });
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

    async images(owner, repo, number, urls) {
      if (urls.length === 0) return new Map();
      const { data } = await octokit.pulls.get({ owner, repo, pull_number: number, mediaType: { format: "full" } });
      const links = imageLinks((data as { body_html?: string }).body_html ?? "", urls.slice(0, MAX_IMAGES));
      const files = new Map<string, ImageFile>();
      let total = 0;
      for (const [url, link] of links) {
        const file = await download(link).catch(() => null);
        if (!file || total + file.data.byteLength > MAX_TOTAL_BYTES) continue;
        total += file.data.byteLength;
        files.set(url, file);
      }
      return files;
    },

    async reviewThreads(owner, repo, number) {
      const threads: ReviewThread[] = [];
      let after: string | null = null;
      do {
        const page: ThreadsPage = await gql<ThreadsPage>(
          `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
            repository(owner: $owner, name: $repo) {
              pullRequest(number: $number) {
                reviewThreads(first: 50, after: $after) {
                  nodes {
                    id path originalLine originalStartLine diffSide subjectType isResolved isOutdated
                    comments(first: 50) { nodes { url body createdAt author { login } originalCommit { oid } } }
                  }
                  pageInfo { hasNextPage endCursor }
                }
              }
            }
          }`,
          { owner, repo, number, after }
        );
        const found = page.repository.pullRequest?.reviewThreads;
        if (!found) break;
        for (const t of found.nodes) {
          const first = t.comments.nodes[0];
          // Only conversations on lines: those have code to compare.
          if (t.subjectType !== "LINE" || t.originalLine === null || !first?.originalCommit) continue;
          threads.push({
            id: t.id,
            url: first.url,
            path: t.path,
            side: t.diffSide === "LEFT" ? "old" : "new",
            startLine: t.originalStartLine ?? t.originalLine,
            endLine: t.originalLine,
            commit: first.originalCommit.oid,
            resolved: t.isResolved,
            outdated: t.isOutdated,
            comments: t.comments.nodes.map((c) => ({
              author: c.author?.login ?? "ghost",
              body: c.body,
              createdAt: c.createdAt,
            })),
          });
        }
        after = found.pageInfo.hasNextPage ? found.pageInfo.endCursor : null;
      } while (after);
      return threads;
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
