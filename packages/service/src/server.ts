import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { PrRef } from "@onion-review/schema";
import { InvalidAnswers, type Reviews } from "./reviews.ts";
import type { ViewedFiles } from "./viewed.ts";

// The local server behind the standalone app: the app's files, and a small JSON API over the
// reviews kept on this machine and the viewed files on GitHub. It listens on localhost only. Other
// websites can't use it: requests must name this server as their host (no DNS rebinding), and
// changes need a header that a cross-site request can't send without the server agreeing to it.

export interface ServerOptions {
  reviews: Reviews;
  /** Viewed files on GitHub, or why they aren't available (e.g. no GitHub token). */
  viewed: ViewedFiles | Error;
  /** The built app to serve; without it, only the API is served. */
  appDir?: string;
}

/** The header every change must carry. */
export const CHANGE_HEADER = "x-onion-review";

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

async function api(options: ServerOptions, request: IncomingMessage, url: URL): Promise<[number, unknown]> {
  const { reviews, viewed } = options;
  if (url.pathname === "/api/reviews" && request.method === "GET") return [200, await reviews.list()];

  const match = PR_PATH.exec(url.pathname);
  if (!match) throw new HttpError(404, "Not found.");
  const pr: PrRef = {
    owner: decodeURIComponent(match[1]!),
    repo: decodeURIComponent(match[2]!),
    number: Number(match[3]),
  };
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
        throw error;
      }
    }
  }

  if (rest === "/viewed") {
    if (viewed instanceof Error) throw new HttpError(503, viewed.message);
    if (request.method === "GET") return [200, { paths: await viewed.viewed(pr) }];
    if (request.method === "PUT") {
      const body = (await readJson(request)) as { paths?: unknown; viewed?: unknown };
      const paths = body.paths;
      if (!Array.isArray(paths) || !paths.every((p) => typeof p === "string") || typeof body.viewed !== "boolean") {
        throw new HttpError(400, "Send { paths: string[], viewed: boolean }.");
      }
      await viewed.setViewed(pr, paths, body.viewed);
      return [200, { ok: true }];
    }
  }
  throw new HttpError(404, "Not found.");
}

/** One of the app's files; anything else is the app's page (it routes itself). */
async function appFile(appDir: string, pathname: string): Promise<{ body: Buffer; type: string } | null> {
  const root = resolve(appDir);
  const wanted = resolve(join(root, normalize(decodeURIComponent(pathname))));
  // Never outside the app's folder.
  const path =
    wanted.startsWith(root + sep) && (await stat(wanted).catch(() => null))?.isFile()
      ? wanted
      : join(root, "index.html");
  const body = await readFile(path).catch(() => null);
  return body ? { body, type: TYPES[extname(path)] ?? "application/octet-stream" } : null;
}

export function createReviewServer(options: ServerOptions): Server {
  const server = createServer((request, response) => {
    void (async () => {
      const port = (server.address() as { port: number } | null)?.port ?? 0;
      if (!isLocalHost(request.headers.host, port)) return send(response, 403, { error: "Only for this machine." });
      const url = new URL(request.url ?? "/", `http://${request.headers.host}`);

      if (url.pathname.startsWith("/api/")) {
        const changes = request.method !== "GET" && request.method !== "HEAD";
        if (changes && request.headers[CHANGE_HEADER] !== "1") {
          return send(response, 403, { error: `Changes need the ${CHANGE_HEADER} header.` });
        }
        try {
          const [status, body] = await api(options, request, url);
          return send(response, status, body);
        } catch (error) {
          if (error instanceof HttpError) return send(response, error.status, { error: error.message });
          return send(response, 502, { error: (error as Error).message });
        }
      }

      if (request.method !== "GET" || !options.appDir) return send(response, 404, { error: "Not found." });
      const file = await appFile(options.appDir, url.pathname);
      if (!file) return send(response, 404, { error: "The app isn't built." });
      response.writeHead(200, { "content-type": file.type });
      response.end(file.body);
    })();
  });
  return server;
}
