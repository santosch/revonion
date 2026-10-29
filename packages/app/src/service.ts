import { parseAnswers, parseBundle, type PrRef } from "@onion-review/schema";
import type { AnswerStore, ViewedSync } from "@onion-review/ui";
import type { LoadResult } from "./load-bundle";

// The app on `onion-review serve`: reviews and answers come from the local server, and viewed
// files go through it to GitHub. Without the server (a static host), none of this is there.

/** A review on this machine, as the server lists it. */
export interface ReviewSummary {
  pr: PrRef & { title: string; url: string; author: string; isDraft: boolean };
  round: number;
  headSha: string;
  generatedAt: string;
  model?: string;
  groups: number;
  questions: number;
  answered: number;
}

const prPath = (pr: PrRef) =>
  `/api/reviews/${encodeURIComponent(pr.owner)}/${encodeURIComponent(pr.repo)}/${pr.number}`;

/** Changes carry the header the server asks for (other sites can't send it). */
const CHANGE = { "content-type": "application/json", "x-onion-review": "1" };

async function body<T>(response: Response): Promise<T> {
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("This page isn't running on `onion-review serve`.");
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(error?.error ?? `The server answered ${response.status}.`);
  }
  return (await response.json()) as T;
}

/**
 * The reviews on this machine when the app runs on `onion-review serve`; "locked" when it does but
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
  const name = `${pr.owner}/${pr.repo}#${pr.number}`;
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
      await body(await fetch(url, { method: "PUT", headers: CHANGE, body: JSON.stringify(answers) }));
    },
  };
}

/**
 * Viewed files on GitHub, through the server (which holds the GitHub token), for the commit the
 * review covered: the server refuses to tick files when the PR has newer commits.
 */
export function serverViewedSync(pr: PrRef, headSha: string): ViewedSync {
  const url = `${prPath(pr)}/viewed`;
  return {
    load: async () => (await body<{ paths: string[] }>(await fetch(url))).paths,
    mark: async (paths) =>
      body<{ failed: string[] }>(
        await fetch(url, { method: "PUT", headers: CHANGE, body: JSON.stringify({ paths, viewed: true, headSha }) })
      ),
  };
}

/** A PR as it appears in the address: owner/repo/number. */
export const prParam = (pr: PrRef) => `${pr.owner}/${pr.repo}/${pr.number}`;

export function parsePrParam(value: string): PrRef | null {
  const match = /^([^/]+)\/([^/]+)\/(\d+)$/.exec(value);
  return match ? { owner: match[1]!, repo: match[2]!, number: Number(match[3]) } : null;
}
