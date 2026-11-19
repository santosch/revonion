import type { graphql } from "@octokit/graphql";
import type { PrRef } from "@revonion/schema";
import { BATCH, githubGraphql, prName } from "./github-graphql.ts";
import type { Reviews } from "./reviews.ts";

// Reviews of PRs that are done don't stay forever: once a PR has been merged or closed for some
// days (7 unless REVONION_KEEP_DAYS says otherwise, "never" keeps everything), its review goes.
// A review generating right now, or opened recently (it may still be open in a window), stays.

/** Whether a PR is still open, and since when it's closed if it isn't. */
export interface PrState {
  open: boolean;
  closedAt: string | null;
}

/** PRs' states on GitHub, by `owner/repo#number`; a PR GitHub doesn't know is left out. */
export type PrStates = (prs: PrRef[]) => Promise<Map<string, PrState>>;

/** GitHub's answer: per PR asked (`p0`, `p1`, …) its state, null where it couldn't be read. */
type Answer = Record<string, { pullRequest: { state: string; closedAt: string | null } | null } | null>;

export function githubPrStates(token: string, client?: typeof graphql): PrStates {
  const github = githubGraphql(token, client);
  return async (prs) => {
    const states = new Map<string, PrState>();
    for (let start = 0; start < prs.length; start += BATCH) {
      const batch = prs.slice(start, start + BATCH);
      const params = batch.map((_, i) => `$o${i}: String!, $r${i}: String!, $n${i}: Int!`).join(", ");
      const fields = batch
        .map(
          (_, i) => `p${i}: repository(owner: $o${i}, name: $r${i}) { pullRequest(number: $n${i}) { state closedAt } }`
        )
        .join("\n");
      const variables: Record<string, string | number> = {};
      batch.forEach((pr, i) => {
        variables[`o${i}`] = pr.owner;
        variables[`r${i}`] = pr.repo;
        variables[`n${i}`] = pr.number;
      });
      // A repository that's gone or out of reach fails its part only; the rest still answers.
      const result = await github
        .request<Answer>(`query(${params}) { ${fields} }`, variables)
        .catch((error: { data?: Answer }) => {
          if (error.data) return error.data;
          throw error;
        });
      batch.forEach((pr, i) => {
        const found = result[`p${i}`]?.pullRequest;
        if (found) states.set(prName(pr), { open: found.state === "OPEN", closedAt: found.closedAt });
      });
    }
    return states;
  };
}

/** How many days a done PR's review is kept, from REVONION_KEEP_DAYS; null keeps everything. */
export function keepDays(env: NodeJS.ProcessEnv = process.env): number | null {
  const value = env.REVONION_KEEP_DAYS?.trim().toLowerCase();
  if (!value) return 7;
  if (value === "never" || value === "forever") return null;
  const days = Number(value);
  if (!Number.isFinite(days) || days < 0)
    throw new Error(`REVONION_KEEP_DAYS must be a number of days or "never", got "${value}"`);
  return days;
}

/** Opened in the app within this long: it may still be open in a window. */
export const RECENT_USE_MS = 2 * 60 * 60 * 1000;

export interface CleanupOptions {
  reviews: Reviews;
  states: PrStates;
  keepDays: number;
  /** When a PR's review was last used in the app, if it was. */
  lastUsed: (pr: PrRef) => number | undefined;
  /** Whether a PR's review is being generated, or was a moment ago. */
  generating: (pr: PrRef) => boolean;
  now?: () => number;
}

/** Removes the reviews of PRs merged or closed longer ago than `keepDays`; which ones it removed. */
export async function removeDoneReviews(options: CleanupOptions): Promise<PrRef[]> {
  const now = options.now?.() ?? Date.now();
  const prs = (await options.reviews.list()).map((r) => r.pr);
  if (prs.length === 0) return [];
  const states = await options.states(prs);
  const removed: PrRef[] = [];
  for (const pr of prs) {
    const state = states.get(prName(pr));
    if (!state || state.open || !state.closedAt) continue;
    if (now - Date.parse(state.closedAt) < options.keepDays * 24 * 60 * 60 * 1000) continue;
    const used = options.lastUsed(pr);
    if ((used !== undefined && now - used < RECENT_USE_MS) || options.generating(pr)) continue;
    await options.reviews.remove(pr);
    removed.push(pr);
  }
  return removed;
}
