import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { InvalidPrRef, isPrRef } from "@revonion/engine";
import {
  isReviewEvent,
  isRunner,
  parseAnalysisSettings,
  type CommentDraft,
  type PrRef,
  type Profile,
} from "@revonion/schema";
import { AnswersConflict, InvalidAnswers, type Reviews } from "./reviews.ts";
import { GenerationBusy, NotRunning, RoundCovered, type Generations } from "./generations.ts";
import type { GitHubReviews } from "./github-review.ts";
import type { PrFinder } from "./prs.ts";
import type { Updates } from "./updates.ts";
import type { ViewedFiles } from "./viewed.ts";

// The local server behind the standalone app: the app's files, and a small JSON API over the
// reviews kept on this machine and the viewed files on GitHub. It runs behind localapp's gate
// (see the CLI), which lets in only the person who started it: localhost by name only, a key per
// launch that only the app's windows and the record's reader have, changes only from the app's own
// pages. The handler checks two things itself as well:
// - requests must name this server as their host (no DNS rebinding);
// - changes need a header that a cross-site request can't send unasked.

export interface ServerOptions {
  reviews: Reviews;
  /** Viewed files on GitHub, or why they aren't available (e.g. no GitHub token). */
  viewed: ViewedFiles | Error;
  /** The built app to serve; without it, only the API is served. */
  appDir?: string;
  /** Where errors that aren't the client's go (default: stderr). */
  log?: (message: string) => void;
  /** Generating reviews from the app, or why it isn't available. */
  generations?: Generations | Error;
  /** The PRs to start a review for, or why they can't be listed. */
  prs?: PrFinder | Error;
  /** Hears that a PR's review is used (read or changed), e.g. so it isn't cleaned up while open. */
  onReviewUse?: (pr: PrRef) => void;
  /** The review on GitHub (comments, conversations, submitting), or why it isn't available. */
  github?: GitHubReviews | Error;
  /** Where the GitHub token comes from, where reviews are kept, and the version, for the profile. */
  about?: Omit<Profile, "github" | "error">;
  /** Whether a newer Revonion is out; without it, updates aren't checked. */
  updates?: Updates;
}

/** The header every change must carry. */
export const CHANGE_HEADER = "x-revonion";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** The most a request body may hold (answers with many comments stay far below this). */
const MAX_BODY = 5 * 1024 * 1024;

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  if (!request.headers["content-type"]?.startsWith("application/json")) {
    throw new HttpError(415, "Send JSON.");
  }
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "Too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Not valid JSON.");
  }
}

/** Only requests addressed to this server on localhost: a page elsewhere can't rebind a name to it. */
function isLocalHost(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}` || host === `[::1]:${port}`;
}

const PR_PATH = /^\/api\/reviews\/([^/]+)\/([^/]+)\/(\d+)(\/.*)?$/;

/** Who Revonion acts as on GitHub, and where its token comes from. */
async function profile(options: ServerOptions): Promise<Profile> {
  const about = options.about ?? { token: "gh" as const, storage: "", version: "" };
  if (!options.prs || options.prs instanceof Error || !options.prs.viewer) {
    return { ...about, github: null, error: options.prs instanceof Error ? options.prs.message : "No GitHub access." };
  }
  try {
    return { ...about, github: await options.prs.viewer() };
  } catch (error) {
    return { ...about, github: null, error: (error as Error).message };
  }
}

async function api(options: ServerOptions, request: IncomingMessage, url: URL): Promise<[number, unknown]> {
  const { reviews, viewed } = options;
  // An open app says it's still there (a server started in the background stops when idle).
  if (url.pathname === "/api/ping" && request.method === "GET") return [200, { ok: true }];
  if (url.pathname === "/api/reviews" && request.method === "GET") return [200, await reviews.list()];

  if (url.pathname === "/api/prs" && request.method === "GET") {
    if (!options.prs || options.prs instanceof Error) {
      throw new HttpError(503, options.prs?.message ?? "Listing PRs isn't available.");
    }
    // The PRs of the reviews and generations on this machine, so their rows show what GitHub knows.
    const others = [
      ...(await reviews.list()).map((r) => r.pr),
      ...(options.generations && !(options.generations instanceof Error)
        ? options.generations.list().map((g) => g.pr)
        : []),
    ];
    return [200, await options.prs.lists(others)];
  }

  // One PR looked up, e.g. pasted into the search: as the lists show it.
  const lookup = /^\/api\/prs\/([^/]+)\/([^/]+)\/(\d+)$/.exec(url.pathname);
  if (lookup && request.method === "GET") {
    if (!options.prs || options.prs instanceof Error || !options.prs.find) {
      throw new HttpError(503, options.prs instanceof Error ? options.prs.message : "Looking up PRs isn't available.");
    }
    const pr = {
      owner: decodeURIComponent(lookup[1]!),
      repo: decodeURIComponent(lookup[2]!),
      number: Number(lookup[3]),
    };
    const found = await options.prs.find(pr);
    if (!found)
      throw new HttpError(404, `GitHub has no PR ${pr.owner}/${pr.repo}#${pr.number} that this token can see.`);
    return [200, found];
  }

  if (url.pathname === "/api/profile" && request.method === "GET") return [200, await profile(options)];
  if (url.pathname === "/api/updates" && request.method === "GET") {
    if (!options.updates) throw new HttpError(404, "Updates aren't checked here.");
    return [200, await options.updates.status(url.searchParams.has("fresh"))];
  }

  if (url.pathname.startsWith("/api/generations")) return generationsApi(options, request, url);

  const match = PR_PATH.exec(url.pathname);
  if (!match) throw new HttpError(404, "Not found.");
  const pr: PrRef = {
    owner: decodeURIComponent(match[1]!),
    repo: decodeURIComponent(match[2]!),
    number: Number(match[3]),
  };
  if (!isPrRef(pr)) throw new HttpError(400, "Not a GitHub PR.");
  options.onReviewUse?.(pr);
  const rest = match[4] ?? "";

  if (rest === "" && request.method === "GET") {
    const round = url.searchParams.get("round");
    const bundle = await reviews.bundle(pr, round ? Number(round) : undefined);
    if (!bundle) throw new HttpError(404, "No such review.");
    return [200, bundle];
  }

  const answers = /^\/rounds\/(\d+)\/answers$/.exec(rest);
  if (answers) {
    const round = Number(answers[1]);
    if (request.method === "GET") return [200, await reviews.loadAnswers(pr, round)];
    if (request.method === "PUT") {
      try {
        return [200, await reviews.saveAnswers(pr, round, await readJson(request))];
      } catch (error) {
        if (error instanceof InvalidAnswers) throw new HttpError(400, error.message);
        // Someone else saved in between: the client merges with what's stored and saves again.
        if (error instanceof AnswersConflict) return [409, { error: error.message, answers: error.current }];
        throw error;
      }
    }
  }

  if (rest === "/github" || rest.startsWith("/github/")) return githubApi(options, request, url, pr, rest.slice(7));

  if (rest === "/viewed") {
    if (viewed instanceof Error) throw new HttpError(503, viewed.message);
    if (request.method === "GET") return [200, { paths: await viewed.viewed(pr) }];
    if (request.method === "PUT") {
      const body = (await readJson(request)) as { paths?: unknown; viewed?: unknown; headSha?: unknown };
      const paths = body.paths;
      const headSha = body.headSha;
      if (
        !Array.isArray(paths) ||
        !paths.every((p) => typeof p === "string") ||
        typeof body.viewed !== "boolean" ||
        (headSha !== undefined && typeof headSha !== "string")
      ) {
        throw new HttpError(400, "Send { paths: string[], viewed: boolean, headSha?: string }.");
      }
      return [200, await viewed.setViewed(pr, paths, body.viewed, headSha)];
    }
  }
  throw new HttpError(404, "Not found.");
}

const isText = (value: unknown): value is string => typeof value === "string";
const isLine = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;
/** A commit the review covered: the full hex id. */
const isSha = (value: unknown): value is string => isText(value) && /^[0-9a-f]{40}$/.test(value);

function isCommentDraft(value: unknown): value is CommentDraft {
  const d = value as Partial<CommentDraft> | null;
  return (
    typeof d === "object" &&
    d !== null &&
    isText(d.path) &&
    d.path !== "" &&
    (d.side === "old" || d.side === "new") &&
    isLine(d.startLine) &&
    isLine(d.endLine) &&
    d.endLine >= d.startLine &&
    typeof d.inDiff === "boolean" &&
    isText(d.body) &&
    d.body.trim() !== "" &&
    isText(d.fileBody)
  );
}

/** The review on GitHub, for the commit the review covered (`headSha`). */
async function githubApi(
  options: ServerOptions,
  request: IncomingMessage,
  url: URL,
  pr: PrRef,
  rest: string
): Promise<[number, unknown]> {
  const { github } = options;
  if (!github || github instanceof Error) throw new HttpError(503, github?.message ?? "GitHub isn't available.");
  const { method } = request;
  if (rest === "" && method === "GET") {
    const headSha = url.searchParams.get("headSha");
    if (!isSha(headSha)) throw new HttpError(400, "Name the reviewed commit: ?headSha=<sha>.");
    return [200, await github.load(pr, headSha)];
  }
  const body = method === "DELETE" ? {} : ((await readJson(request)) as Record<string, unknown>);
  const headSha = body.headSha;
  const needsHead = () => {
    if (!isSha(headSha)) throw new HttpError(400, "Send the reviewed commit as headSha.");
    return headSha;
  };
  const text = () => {
    if (!isText(body.body) || !body.body.trim()) throw new HttpError(400, "Send the text as body.");
    return body.body;
  };

  if (rest === "/comments" && method === "POST") {
    if (!isCommentDraft(body.draft)) {
      throw new HttpError(400, "Send { headSha, draft: { path, side, startLine, endLine, inDiff, body, fileBody } }.");
    }
    return [201, await github.comment(pr, needsHead(), body.draft)];
  }
  const comment = /^\/comments\/([\w=-]+)$/.exec(rest);
  if (comment && method === "PATCH") {
    await github.editComment(comment[1]!, text());
    return [200, { ok: true }];
  }
  if (comment && method === "DELETE") {
    await github.deleteComment(comment[1]!);
    return [200, { ok: true }];
  }
  const thread = /^\/threads\/([\w=-]+)\/(replies|resolved)$/.exec(rest);
  if (thread?.[2] === "replies" && method === "POST") {
    return [201, await github.reply(pr, needsHead(), thread[1]!, text())];
  }
  if (thread?.[2] === "resolved" && method === "PUT") {
    if (typeof body.resolved !== "boolean") throw new HttpError(400, "Send { resolved: boolean }.");
    await github.resolve(thread[1]!, body.resolved);
    return [200, { ok: true }];
  }
  const submitted = /^\/reviews\/([\w=-]+)$/.exec(rest);
  if (submitted && method === "PATCH") {
    await github.editReview(submitted[1]!, text());
    return [200, { ok: true }];
  }
  const posted = /^\/conversation\/([\w=-]+)$/.exec(rest);
  if (posted && method === "PATCH") {
    await github.editPrComment(posted[1]!, text());
    return [200, { ok: true }];
  }
  if (rest === "/conversation" && method === "POST") {
    return [201, await github.commentOnPr(pr, text())];
  }
  if (rest === "/submit" && method === "POST") {
    if (!isReviewEvent(body.event) || !isText(body.body)) {
      throw new HttpError(400, 'Send { headSha, event: "COMMENT" | "APPROVE" | "REQUEST_CHANGES", body }.');
    }
    return [201, await github.submit(pr, needsHead(), body.event, body.body)];
  }
  throw new HttpError(404, "Not found.");
}

async function generationsApi(options: ServerOptions, request: IncomingMessage, url: URL): Promise<[number, unknown]> {
  const { generations } = options;
  if (!generations || generations instanceof Error) {
    throw new HttpError(503, generations?.message ?? "Generating isn't available.");
  }
  if (url.pathname === "/api/generations" && request.method === "GET") return [200, generations.list()];
  if (url.pathname === "/api/generations" && request.method === "POST") {
    const body = (await readJson(request)) as Record<string, unknown>;
    const pr = { owner: body.owner, repo: body.repo, number: body.number };
    const { runner } = body;
    if (
      typeof pr.owner !== "string" ||
      typeof pr.repo !== "string" ||
      typeof pr.number !== "number" ||
      !isPrRef(pr as PrRef) ||
      !isRunner(runner) ||
      (body.ai !== undefined && typeof body.ai !== "boolean") ||
      (body.newRound !== undefined && typeof body.newRound !== "boolean")
    ) {
      throw new HttpError(
        400,
        'Send { owner, repo, number, runner: "local" | "github-actions", ai?, model?, maxCostUsd?, style?, newRound? }.'
      );
    }
    const settings = parseAnalysisSettings(body);
    if (typeof settings === "string") throw new HttpError(400, `${settings}.`);
    try {
      // Only a round the newest one doesn't cover: refused before anything is spent.
      if (body.newRound === true) await generations.checkNewRound(pr as PrRef);
      const started = generations.start({
        pr: pr as PrRef,
        runner,
        ai: body.ai !== false,
        settings,
      });
      return [202, started];
    } catch (error) {
      if (error instanceof GenerationBusy || error instanceof RoundCovered) throw new HttpError(409, error.message);
      throw error;
    }
  }
  const match = /^\/api\/generations\/([0-9a-f-]+)(\/cancel)?$/.exec(url.pathname);
  if (match && !match[2] && request.method === "GET") {
    const found = generations.get(match[1]!);
    if (!found) throw new HttpError(404, "No such generation.");
    return [200, found];
  }
  if (match?.[2] && request.method === "POST") {
    try {
      const cancelled = generations.cancel(match[1]!);
      if (!cancelled) throw new HttpError(404, "No such generation.");
      return [202, cancelled];
    } catch (error) {
      if (error instanceof NotRunning) throw new HttpError(409, error.message);
      throw error;
    }
  }
  throw new HttpError(404, "Not found.");
}

/** One of the app's files; anything else is the app's page (it routes itself). */
async function appFile(appDir: string, pathname: string): Promise<{ body: Buffer; type: string } | null> {
  const root = resolve(appDir);
  const wanted = resolve(join(root, normalize(pathname)));
  // Never outside the app's folder.
  const path =
    wanted.startsWith(root + sep) && (await stat(wanted).catch(() => null))?.isFile()
      ? wanted
      : join(root, "index.html");
  const body = await readFile(path).catch(() => null);
  return body ? { body, type: TYPES[extname(path)] ?? "application/octet-stream" } : null;
}

/**
 * The app's files and the API, as a request listener. It doesn't ask for a key: run it behind a
 * gate that does (the CLI runs it behind localapp's).
 */
export function createReviewHandler(options: ServerOptions): RequestListener {
  const log = options.log ?? ((message: string) => process.stderr.write(`${message}\n`));

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const port = request.socket.localPort ?? 0;
    if (!isLocalHost(request.headers.host, port)) return send(response, 403, { error: "Only for this machine." });
    let url: URL;
    let pathname: string;
    try {
      url = new URL(request.url ?? "/", `http://${request.headers.host}`);
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return send(response, 400, { error: "Not a valid address." });
    }

    if (pathname.startsWith("/api/")) {
      const changes = request.method !== "GET" && request.method !== "HEAD";
      if (changes && request.headers[CHANGE_HEADER] !== "1") {
        return send(response, 403, { error: `Changes need the ${CHANGE_HEADER} header.` });
      }
      try {
        const [status, body] = await api(options, request, url);
        return send(response, status, body);
      } catch (error) {
        if (error instanceof HttpError) return send(response, error.status, { error: error.message });
        if (error instanceof InvalidPrRef) return send(response, 400, { error: error.message });
        // Anything else is this machine's or GitHub's problem: the detail goes to the terminal.
        log(`revonion: ${request.method} ${url.pathname} failed: ${(error as Error).stack ?? String(error)}`);
        return send(response, 500, { error: (error as Error).message.split("\n")[0]?.slice(0, 300) ?? "Failed." });
      }
    }

    if (request.method !== "GET" || !options.appDir) return send(response, 404, { error: "Not found." });
    const file = await appFile(options.appDir, pathname);
    if (!file) return send(response, 404, { error: "The app isn't built." });
    response.writeHead(200, {
      "content-type": file.type,
      // The build's assets carry a hash in their names and never change; everything else (the page,
      // its icons) is checked on every load, so a new version shows at once.
      "cache-control": pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    });
    response.end(file.body);
  }

  return (request, response) => {
    handle(request, response).catch((error: unknown) => {
      // Nothing a request does may stop the server.
      log(`revonion: ${request.method} ${request.url} failed: ${(error as Error).stack ?? String(error)}`);
      if (!response.headersSent) send(response, 500, { error: "Failed." });
      else response.destroy();
    });
  };
}
