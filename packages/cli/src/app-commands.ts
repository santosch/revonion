import { existsSync, readFileSync } from "node:fs";
import type { RequestListener } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { defineApp, type LocalApp } from "@santosch/localapp";
import type { PrRef } from "@revonion/schema";
import {
  agentRuntime,
  defaultStateDir,
  GenerateError,
  Git,
  octokitSource,
  revonionHome,
  resolveToken,
  tokenSource,
  VERSION,
} from "@revonion/engine";
import {
  createReviewHandler,
  Generations,
  githubPrFinder,
  githubReviews,
  githubViewedFiles,
  octokitActions,
  githubPrStates,
  keepDays,
  RECENT_USE_MS,
  RepoCache,
  removeDoneReviews,
  Reviews,
  TOKEN_ENV,
  Updates,
  type Install,
} from "@revonion/service";
import type { Io } from "./cli.ts";
import { openLink } from "./open-link.ts";
import { UsageError } from "./usage.ts";

// The app's commands, on localapp: `serve` runs the server, `open` (plain `revonion`) starts one in
// the background if none runs and opens the app's window, `start` does the same without a window
// (for programs that embed Revonion), `stop` stops it, `status` says where it runs, `install` adds
// a menu entry. localapp keeps the server's record (pid, port, key), its log and its start lock in
// Revonion's storage, and puts its gate in front of the server: localhost only, a key per launch
// that only the app's windows and the record's reader have, changes only from the app's own pages.

const DEFAULT_PORT = 4420;
/** When old reviews are first cleaned up after the start, and how often after that. */
const CLEANUP_FIRST_MS = 60_000;
const CLEANUP_EVERY_MS = 6 * 60 * 60 * 1000;

/**
 * The built app that `serve` hands to the browser: next to this file in the published package,
 * else the workspace's build.
 */
function appDir(): string {
  const bundled = fileURLToPath(new URL("./app", import.meta.url));
  if (existsSync(join(bundled, "index.html"))) return bundled;
  return join(dirname(fileURLToPath(import.meta.resolve("@revonion/app/package.json"))), "dist");
}

/**
 * How this Revonion runs: from a checkout of its repository (this file is in its packages/cli),
 * with the checkout's commit now, or as the npm package at its version.
 */
async function installed(): Promise<Install> {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const own = (() => {
    try {
      const pkg = JSON.parse(readFileSync(join(root, "packages/cli/package.json"), "utf8")) as { name?: string };
      return pkg.name === "revonion" && existsSync(join(root, ".git"));
    } catch {
      return false;
    }
  })();
  if (own) {
    try {
      const git = new Git(root);
      const [commit = "", date = ""] = (await git.run(["log", "-1", "--format=%H %cI"])).trim().split(" ");
      const branch = (await git.run(["rev-parse", "--abbrev-ref", "HEAD"])).trim();
      if (commit) return { kind: "checkout", root, branch, commit, date };
    } catch {
      // Not a repository git can read after all: as the package.
    }
  }
  return { kind: "package", version: VERSION };
}

/** Every command but `serve` only launches, stops or asks: the server's handler isn't theirs. */
const notServing: RequestListener = (_, response) => response.writeHead(503).end();

/** Revonion as a local app, serving `handler`; `busy` keeps it from stopping while it works. */
function revonionApp(handler: RequestListener = notServing, busy?: () => boolean): LocalApp {
  const app = appDir();
  return defineApp({
    name: "revonion",
    title: "Revonion",
    description: "Review large pull requests from the outside in",
    handler,
    port: DEFAULT_PORT,
    idle: "30m",
    ...(busy ? { busy } : {}),
    icon: { png: join(app, "icon-256.png"), svg: join(app, "revonion.svg") },
    categories: "Development;",
    dir: revonionHome(),
  });
}

export async function runServe(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      "port": { type: "string" },
      "state-dir": { type: "string" },
      "billing": { type: "string", default: "auto" },
      // Started by `revonion`: any free port when the default is taken, and stop when idle.
      "background": { type: "boolean", default: false },
    },
    strict: true,
  });
  const billing = values.billing;
  if (billing !== "auto" && billing !== "subscription") {
    throw new UsageError(`--billing must be "auto" or "subscription", got "${billing}"`);
  }
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && !(Number.isInteger(port) && port >= 0 && port <= 65535)) {
    throw new UsageError(`--port must be a port number, got "${values.port}"`);
  }
  const app = appDir();
  if (!existsSync(join(app, "index.html"))) throw new GenerateError(`The app isn't built (${app}). Run: pnpm build`);
  // Without a GitHub token the reviews still open; what needs GitHub says why it can't.
  const token = await resolveToken().catch((error: unknown) => error as Error);
  const stateDir = values["state-dir"] ?? defaultStateDir();
  const withToken = <T>(make: (token: string) => T): T | Error => (token instanceof Error ? token : make(token));
  if (typeof token === "string") {
    // Git (cloning and fetching for the analysis) reads it here, through the cache's credential helper.
    process.env[TOKEN_ENV] = token;
    process.env.GIT_TERMINAL_PROMPT = "0";
  }
  const cache = new RepoCache(join(revonionHome(), "cache"));
  // Checkouts of processes that stopped during a run; those of running ones stay.
  await cache.clean();
  const generations = withToken(
    (t) =>
      new Generations({
        stateDir,
        github: octokitSource(t),
        cache,
        runtime: (agent) => agentRuntime(agent, { billing }),
        actions: octokitActions(t),
      })
  );
  const reviews = new Reviews(stateDir);
  // When each PR's review was last used in the app, so cleaning up leaves it while it may be open.
  const lastUse = new Map<string, number>();
  const prKey = (pr: PrRef) => `${pr.owner}/${pr.repo}#${pr.number}`;
  const handler = createReviewHandler({
    reviews,
    viewed: withToken(githubViewedFiles),
    prs: withToken(githubPrFinder),
    github: withToken(githubReviews),
    generations,
    appDir: app,
    onReviewUse: (pr) => lastUse.set(prKey(pr), Date.now()),
    about: { token: tokenSource(), storage: stateDir, version: VERSION },
    updates: new Updates({ install: await installed(), ...(typeof token === "string" ? { token } : {}) }),
    openLink,
  });
  const keep = (() => {
    try {
      return keepDays();
    } catch (error) {
      throw new UsageError((error as Error).message);
    }
  })();
  if (typeof token === "string" && keep !== null) {
    // Reviews of PRs merged or closed longer ago than REVONION_KEEP_DAYS go: soon after the start,
    // then every few hours.
    const cleanUp = (): void =>
      void removeDoneReviews({
        reviews,
        states: githubPrStates(token),
        keepDays: keep,
        lastUsed: (pr) => lastUse.get(prKey(pr)),
        // Generating now, or finished a moment ago (the round just made may not be opened yet).
        generating: (pr) =>
          !(generations instanceof Error) &&
          generations
            .list()
            .some(
              (g) =>
                prKey(g.pr) === prKey(pr) &&
                (g.state === "running" || Date.now() - Date.parse(g.finishedAt ?? "") < RECENT_USE_MS)
            ),
      }).then(
        (removed) => {
          if (removed.length > 0) {
            io.stderr(`Removed the reviews of ${removed.map(prKey).join(", ")}: done for more than ${keep} days.`);
          }
        },
        (error: unknown) => io.stderr(`warning: couldn't clean up old reviews: ${(error as Error).message}`)
      );
    setTimeout(cleanUp, CLEANUP_FIRST_MS).unref();
    setInterval(cleanUp, CLEANUP_EVERY_MS).unref();
  }
  if (token instanceof Error) {
    io.stderr(
      `warning: without a GitHub token, viewed files don't sync and nothing can be generated: ${token.message}`
    );
  }
  // A generation still running keeps a background server from stopping when the app is closed.
  const busy = () => !(generations instanceof Error) && generations.list().some((g) => g.state === "running");
  await revonionApp(handler, busy).serve({ ...(port !== undefined ? { port } : {}), background: values.background });
  return 0;
}

/** `open`, `stop`, `status` and `install` are localapp's, with its messages and exit codes. */
export const runLocalApp = (command: string, args: string[]): Promise<number> => revonionApp().run([command, ...args]);

/**
 * Makes sure a server runs, without opening a window, and prints where: `{"port":…,"pid":…}` on
 * stdout. For programs that use Revonion's API; they read the key from the server's record, which
 * only this user can read. A start at the same moment as another launch takes the same lock, so
 * exactly one server runs.
 */
export async function runStart(io: Io): Promise<number> {
  const app = revonionApp();
  // A request through localapp starts the server if none runs.
  await app.fetch("/api/ping");
  const status = await app.status();
  if (!status) throw new GenerateError("Revonion didn't start.");
  io.stdout(JSON.stringify({ port: status.port, pid: status.pid }));
  return 0;
}
