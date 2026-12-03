import {
  parseAnswers,
  parseBundle,
  type AnalysisSettings,
  type Generation,
  type PrLists,
  type PrRef,
  type Profile,
  type ReviewSummary,
  type Runner,
  type UpdateStatus,
} from "@revonion/schema";
import {
  ActionNeeded,
  AnswersChanged,
  dismissToast,
  toastError,
  type AnswerStore,
  type GitHubReviewSync,
  type ViewedSync,
} from "@revonion/ui";
import type { LoadResult } from "./load-bundle";

// The app on `revonion serve`: reviews and answers come from the local server, and viewed
// files go through it to GitHub. Without the server (a static host), none of this is there.

const prPath = (pr: PrRef) =>
  `/api/reviews/${encodeURIComponent(pr.owner)}/${encodeURIComponent(pr.repo)}/${pr.number}`;

/** Changes carry the header the server asks for (other sites can't send it). */
const CHANGE = { "content-type": "application/json", "x-revonion": "1" };

const KEPT = "Answers that couldn't be saved are kept in this browser until they are.";

/**
 * The server's gate turned this window away: Revonion restarted (a new key per start), and the
 * window was let in by the one before. Said once, whatever asked.
 */
function restarted(): ActionNeeded {
  const error = new ActionNeeded(
    "Revonion was restarted",
    `This window lost its access. Open Revonion again from your start menu, or run \`revonion\` in a terminal. ${KEPT}`
  );
  toastError(error, "");
  return error;
}

/** The server doesn't answer at all: it stopped. */
function stopped(): ActionNeeded {
  const error = new ActionNeeded(
    "Revonion isn't running",
    `Its server stopped, so nothing loads or saves. Open Revonion from your start menu, or run \`revonion\` in a terminal. ${KEPT}`
  );
  toastError(error, "");
  return error;
}

/** A request to the server; one that can't reach it says so. */
async function call(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw stopped();
  }
}

async function body<T>(response: Response): Promise<T> {
  if (response.status === 401) throw restarted();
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
    const parsed = parseBundle(await body<unknown>(await call(prPath(pr))));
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
      const data = await body<unknown>(await call(url));
      if (data === null) return null;
      const parsed = parseAnswers(data);
      return parsed.ok ? parsed.value : null;
    },
    save: async (answers) => {
      const response = await call(url, { method: "PUT", headers: CHANGE, body: JSON.stringify(answers) });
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
    load: async () => (await body<{ paths: string[] }>(await call(url))).paths,
    mark: async (paths) =>
      body<{ failed: string[]; changed: string[] }>(
        await call(url, { method: "PUT", headers: CHANGE, body: JSON.stringify({ paths, viewed: true, headSha }) })
      ),
  };
}

/** The PR's review on GitHub, through the server, for the commit the review covered. */
export function serverGitHubReview(pr: PrRef, headSha: string): GitHubReviewSync {
  const base = `${prPath(pr)}/github`;
  const send = async <T>(method: string, path: string, payload?: Record<string, unknown>) =>
    body<T>(
      await call(`${base}${path}`, {
        method,
        headers: CHANGE,
        ...(payload ? { body: JSON.stringify({ headSha, ...payload }) } : {}),
      })
    );
  const id = encodeURIComponent;
  return {
    load: async () => body(await call(`${base}?headSha=${headSha}`)),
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
  return body<PrLists>(await call("/api/prs"));
}

/** The generations the server ran since it started, newest first. */
export async function listGenerations(): Promise<Generation[]> {
  return body<Generation[]>(await call("/api/generations"));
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
    await call("/api/generations", {
      method: "POST",
      headers: CHANGE,
      body: JSON.stringify({ ...pr, runner, ...settings, ...(newRound ? { newRound } : {}) }),
    })
  );
}

/** Stops a running generation. */
export async function cancelGeneration(id: string): Promise<Generation> {
  return body<Generation>(
    await call(`/api/generations/${encodeURIComponent(id)}/cancel`, { method: "POST", headers: CHANGE })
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
  // A server that restarted or stopped is said at once, not only when something is saved.
  const ping = () =>
    fetch("/api/ping").then(
      (response) => {
        if (response.status === 401) restarted();
        else if (response.ok) dismissToast("action-needed");
      },
      () => stopped()
    );
  const timer = setInterval(() => void ping(), PING_MS);
  const onVisible = () => {
    if (document.visibilityState === "visible") void ping();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/**
 * Opens links to other sites through the server, in the default browser: the app's window is a
 * Chromium app window, which would open them in a tab of that browser instead. Clicks, Cmd/Ctrl-
 * clicks and middle clicks alike; if the server can't, the link opens as it would have. Returns the
 * function that stops it.
 */
export function openLinksInDefaultBrowser(): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || (event.button !== 0 && event.button !== 1)) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download")) return;
    const url = new URL(anchor.href, location.href);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.origin === location.origin) return;
    event.preventDefault();
    void fetch("/api/open", { method: "POST", headers: CHANGE, body: JSON.stringify({ url: url.href }) })
      .then((response) => {
        if (!response.ok) throw new Error(`${response.status}`);
      })
      .catch(() => window.open(url.href, "_blank", "noreferrer"));
  };
  document.addEventListener("click", onClick);
  document.addEventListener("auxclick", onClick);
  return () => {
    document.removeEventListener("click", onClick);
    document.removeEventListener("auxclick", onClick);
  };
}

/** Who Revonion acts as on GitHub, where its token comes from, and where it keeps reviews. */
export async function loadProfile(): Promise<Profile> {
  return body<Profile>(await call("/api/profile"));
}

/** Whether a newer Revonion is out; `fresh` has the server ask GitHub or npm again now. */
export async function loadUpdates(fresh = false): Promise<UpdateStatus> {
  return body<UpdateStatus>(await call(`/api/updates${fresh ? "?fresh" : ""}`));
}
