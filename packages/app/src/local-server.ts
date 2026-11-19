import {
  parseAnswers,
  parseBundle,
  type AnalysisSettings,
  type Generation,
  type PrLists,
  type PrRef,
  type ReviewSummary,
  type Runner,
} from "@revonion/schema";
import { AnswersChanged, type AnswerStore, type GitHubReviewSync, type ViewedSync } from "@revonion/ui";
import type { LoadResult } from "./load-bundle";

// The app on `revonion serve`: reviews and answers come from the local server, and viewed
// files go through it to GitHub. Without the server (a static host), none of this is there.

const prPath = (pr: PrRef) =>
  `/api/reviews/${encodeURIComponent(pr.owner)}/${encodeURIComponent(pr.repo)}/${pr.number}`;

/** Changes carry the header the server asks for (other sites can't send it). */
const CHANGE = { "content-type": "application/json", "x-revonion": "1" };

async function body<T>(response: Response): Promise<T> {
  // The server's gate: Revonion restarted (a new key per start), so this window was let in by
  // the one before.
  if (response.status === 401) {
    throw new Error("Revonion restarted and this window lost its access. Run `revonion` to open it again");
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("This page isn't running on `revonion serve`.");
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(error?.error ?? `The server answered ${response.status}.`);
  }
  return (await response.json()) as T;
}

/**
 * The reviews on this machine when the app runs on `revonion serve`; "locked" when it does but
 * the page wasn't opened with the link `serve` printed (the server needs its launch key); null on
 * any other host.
 */
export async function listReviews(): Promise<ReviewSummary[] | "locked" | null> {
  try {
    const response = await fetch("/api/reviews");
    if (!response.headers.get("content-type")?.includes("application/json")) return null;
    if (response.status === 401) return "locked";
    return response.ok ? ((await response.json()) as ReviewSummary[]) : null;
  } catch {
    return null;
  }
}

export async function loadReview(pr: PrRef): Promise<LoadResult> {
  const name = prKey(pr);
  try {
    const parsed = parseBundle(await body<unknown>(await fetch(prPath(pr))));
    return parsed.ok
      ? { ok: true, bundle: parsed.value, kind: "service", source: name }
      : { ok: false, error: `The review of ${name} isn't valid:\n${parsed.error}` };
  } catch (error) {
    return { ok: false, error: `Loading the review of ${name} failed: ${(error as Error).message}` };
  }
}

/** Answers kept by the server, next to the review's round. */
export function serverAnswerStore(pr: PrRef, round: number): AnswerStore {
  const url = `${prPath(pr)}/rounds/${round}/answers`;
  return {
    load: async () => {
      const data = await body<unknown>(await fetch(url));
      if (data === null) return null;
      const parsed = parseAnswers(data);
      return parsed.ok ? parsed.value : null;
    },
    save: async (answers) => {
      const response = await fetch(url, { method: "PUT", headers: CHANGE, body: JSON.stringify(answers) });
      // Saved meanwhile from somewhere else: the review merges what's stored and saves again.
      if (response.status === 409) {
        const { answers: current } = (await response.json()) as { answers: unknown };
        const parsed = current === null ? null : parseAnswers(current);
        throw new AnswersChanged(parsed?.ok ? parsed.value : null);
      }
      const parsed = parseAnswers(await body<unknown>(response));
      return parsed.ok ? parsed.value : undefined;
    },
  };
}

/**
 * Viewed files on GitHub, through the server (which holds the GitHub token), for the commit the
 * review covered: files that changed after it aren't ticked.
 */
export function serverViewedSync(pr: PrRef, headSha: string): ViewedSync {
  const url = `${prPath(pr)}/viewed`;
  return {
    load: async () => (await body<{ paths: string[] }>(await fetch(url))).paths,
    mark: async (paths) =>
      body<{ failed: string[]; changed: string[] }>(
        await fetch(url, { method: "PUT", headers: CHANGE, body: JSON.stringify({ paths, viewed: true, headSha }) })
      ),
  };
}

/** The PR's review on GitHub, through the server, for the commit the review covered. */
export function serverGitHubReview(pr: PrRef, headSha: string): GitHubReviewSync {
  const base = `${prPath(pr)}/github`;
  const send = async <T>(method: string, path: string, payload?: Record<string, unknown>) =>
    body<T>(
      await fetch(`${base}${path}`, {
        method,
        headers: CHANGE,
        ...(payload ? { body: JSON.stringify({ headSha, ...payload }) } : {}),
      })
    );
  const id = encodeURIComponent;
  return {
    load: async () => body(await fetch(`${base}?headSha=${headSha}`)),
    comment: (draft) => send("POST", "/comments", { draft }),
    editComment: async (commentId, text) => {
      await send("PATCH", `/comments/${id(commentId)}`, { body: text });
    },
    deleteComment: async (commentId) => {
      await send("DELETE", `/comments/${id(commentId)}`);
    },
    reply: (threadId, text) => send("POST", `/threads/${id(threadId)}/replies`, { body: text }),
    resolve: async (threadId, resolved) => {
      await send("PUT", `/threads/${id(threadId)}/resolved`, { resolved });
    },
    submit: (event, text) => send("POST", "/submit", { event, body: text }),
    commentOnPr: (text) => send("POST", "/conversation", { body: text }),
  };
}

/** The PRs to start a review for (from GitHub, through the server). */
export async function listPrs(): Promise<PrLists> {
  return body<PrLists>(await fetch("/api/prs"));
}

/** The generations the server ran since it started, newest first. */
export async function listGenerations(): Promise<Generation[]> {
  return body<Generation[]>(await fetch("/api/generations"));
}

/**
 * Starts generating a PR's review (with the AI analysis); it runs on in the background. With
 * `newRound`, the server refuses (409) when the newest round already covers the PR's head.
 */
export async function startGeneration(
  pr: PrRef,
  runner: Runner,
  settings: AnalysisSettings = {},
  { newRound = false }: { newRound?: boolean } = {}
): Promise<Generation> {
  return body<Generation>(
    await fetch("/api/generations", {
      method: "POST",
      headers: CHANGE,
      body: JSON.stringify({ ...pr, runner, ...settings, ...(newRound ? { newRound } : {}) }),
    })
  );
}

/** Stops a running generation. */
export async function cancelGeneration(id: string): Promise<Generation> {
  return body<Generation>(
    await fetch(`/api/generations/${encodeURIComponent(id)}/cancel`, { method: "POST", headers: CHANGE })
  );
}

/** A PR from what someone pastes: its GitHub link, or owner/repo#number. */
export function parsePrLink(text: string): PrRef | null {
  const trimmed = text.trim();
  const link = /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/.exec(trimmed);
  const short = /^([^/\s#]+)\/([^/\s#]+)#(\d+)$/.exec(trimmed);
  const match = link ?? short;
  return match ? { owner: match[1]!, repo: match[2]!, number: Number(match[3]) } : null;
}

/** A PR as one string, e.g. to key lists by. */
export const prKey = (pr: PrRef) => `${pr.owner}/${pr.repo}#${pr.number}`;

/** A PR as it appears in the address: owner/repo/number. */
export const prParam = (pr: PrRef) => `${pr.owner}/${pr.repo}/${pr.number}`;

export function parsePrParam(value: string): PrRef | null {
  const match = /^([^/]+)\/([^/]+)\/(\d+)$/.exec(value);
  return match ? { owner: match[1]!, repo: match[2]!, number: Number(match[3]) } : null;
}

/** How often an open app tells the server it's there. */
const PING_MS = 60_000;

/**
 * Tells the server, while the app is open, that it's still used (a server `revonion` started
 * in the background stops when idle). Returns the function that stops it.
 */
export function keepServerAlive(): () => void {
  const timer = setInterval(() => void fetch("/api/ping").catch(() => undefined), PING_MS);
  return () => clearInterval(timer);
}
