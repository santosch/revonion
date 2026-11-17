import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import type { Server } from "node:http";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  claudeCodeRuntime,
  defaultStateDir,
  GenerateError,
  octokitSource,
  revonionHome,
  resolveToken,
} from "@revonion/engine";
import {
  createReviewServer,
  Generations,
  githubPrFinder,
  githubReviews,
  githubViewedFiles,
  octokitActions,
  RepoCache,
  Reviews,
  TOKEN_ENV,
} from "@revonion/service";
import { openWindow, thisHost } from "./app-window.ts";
import type { Io } from "./cli.ts";
import { install, thisCli } from "./install.ts";
import {
  isUp,
  keyLink,
  launchLink,
  readRecord,
  removeRecord,
  writeRecord,
  type ServerRecord,
} from "./server-record.ts";
import { UsageError } from "./usage.ts";

// The app's commands: `serve` runs the server, `open` (plain `revonion`) starts one in the
// background if none runs and opens the app's window, `start` does the same without a window (for
// programs that embed Revonion), `stop` stops it, `install` adds a menu entry.

const DEFAULT_PORT = 4420;
/** A server started in the background stops after this long without the app. */
const IDLE_MS = 30 * 60_000;

/** The built app that `serve` hands to the browser. */
function appDir(): string {
  return join(dirname(fileURLToPath(import.meta.resolve("@revonion/app/package.json"))), "dist");
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((started, failed) => {
    server.once("error", failed);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", failed);
      started((server.address() as { port: number }).port);
    });
  });
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** The running server, if the record names one that still answers. */
async function running(): Promise<ServerRecord | null> {
  const record = await readRecord();
  return record && (await isUp(record)) ? record : null;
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
  const port = Number(values.port ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new UsageError(`--port must be a port number, got "${values.port}"`);
  }
  const app = appDir();
  if (!existsSync(join(app, "index.html"))) throw new GenerateError(`The app isn't built (${app}). Run: pnpm build`);
  // Another server owns the record (and the cache's checkouts): a second one only runs alongside.
  const other = await running();
  if (other && values.background) {
    io.stderr(`Revonion is already running (process ${other.pid}).`);
    return 0;
  }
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
  const generations = withToken(
    (t) =>
      new Generations({
        stateDir,
        github: octokitSource(t),
        cache,
        // Claude Code doesn't need the GitHub token.
        runtime: () => claudeCodeRuntime({ billing, env: { ...process.env, [TOKEN_ENV]: undefined } }),
        actions: octokitActions(t),
      })
  );
  // A new key every launch: only someone who sees the link (or the record) can use this server.
  const key = randomBytes(24).toString("base64url");
  const server = createReviewServer({
    reviews: new Reviews(stateDir),
    viewed: withToken(githubViewedFiles),
    prs: withToken(githubPrFinder),
    github: withToken(githubReviews),
    generations,
    appDir: app,
    key,
  });

  if (!other) await cache.clean();
  let actual: number;
  try {
    actual = await listen(server, port);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    if (!values.background || values.port !== undefined) {
      throw new GenerateError(`Port ${port} is in use. Pick another with --port.`);
    }
    actual = await listen(server, 0);
  }
  const record: ServerRecord = { pid: process.pid, port: actual, key };
  if (!other) await writeRecord(record);
  io.stderr(`Revonion is running. Open: ${keyLink(record)}`);
  io.stderr(values.background ? "(It stops when idle, or with: revonion stop)" : "(Ctrl+C to stop)");
  if (token instanceof Error) {
    io.stderr(
      `warning: without a GitHub token, viewed files don't sync and nothing can be generated: ${token.message}`
    );
  }

  await new Promise<void>((stopped) => {
    const stop = () => {
      server.close(() => stopped());
      // The app's open connections would keep the server waiting.
      server.closeAllConnections();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    if (values.background) {
      // A monotonic clock: time the machine was asleep doesn't count as idle.
      let lastRequest = performance.now();
      server.on("request", () => (lastRequest = performance.now()));
      const busy = () => !(generations instanceof Error) && generations.list().some((g) => g.state === "running");
      setInterval(() => {
        if (performance.now() - lastRequest > IDLE_MS && !busy()) {
          io.stderr("Revonion stops: the app hasn't been open for a while.");
          stop();
        }
      }, 60_000).unref();
    }
  });
  await removeRecord(process.pid);
  if (values.background) {
    // Analyses still running (Claude Code, git) are in this server's process group (it was started
    // detached): they stop with it rather than write a round nobody follows.
    process.removeAllListeners("SIGTERM");
    process.kill(-process.pid, "SIGTERM");
  }
  return 0;
}

/** The server log, cut back when it grows past this. */
const LOG_LIMIT = 1_000_000;

/** Starts `serve --background` detached, its output in a log, and waits until a server answers. */
async function startInBackground(): Promise<ServerRecord> {
  const logPath = join(revonionHome(), "server.log");
  await mkdir(dirname(logPath), { recursive: true });
  if (((await stat(logPath).catch(() => null))?.size ?? 0) > LOG_LIMIT) await rm(logPath, { force: true });
  // The log has the link with the key in it.
  const log = await open(logPath, "a", 0o600);
  await log.chmod(0o600);
  const [node, ...cli] = thisCli();
  let exited = false;
  const child = spawn(node!, [...cli, "serve", "--background"], { detached: true, stdio: ["ignore", log.fd, log.fd] })
    .once("exit", () => (exited = true))
    .once("error", () => (exited = true));
  child.unref();
  await log.close();
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && !exited) {
    // Any server that answers will do: another launch may have started one at the same time.
    const record = await running();
    if (record) return record;
    await delay(200);
  }
  const record = await running();
  if (record) return record;
  const output = (await readFile(logPath, "utf8").catch(() => "")).trim().split("\n").slice(-5).join("\n");
  throw new GenerateError(`Revonion didn't start (its log: ${logPath}):\n${output}`);
}

/** Only one launch starts a server at a time; another one waits for that server. */
async function startOnce(): Promise<ServerRecord> {
  const lock = join(revonionHome(), "starting.lock");
  await mkdir(dirname(lock), { recursive: true });
  for (const deadline = Date.now() + 40_000; Date.now() < deadline;) {
    const handle = await open(lock, "wx").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
      return null;
    });
    if (handle) {
      try {
        return (await running()) ?? (await startInBackground());
      } finally {
        await handle.close();
        await rm(lock, { force: true });
      }
    }
    const record = await running();
    if (record) return record;
    // A lock older than any start is left over from a launch that was killed.
    const age = Date.now() - ((await stat(lock).catch(() => null))?.mtimeMs ?? 0);
    if (age > 35_000) await rm(lock, { force: true });
    await delay(250);
  }
  throw new GenerateError("Revonion didn't start: another launch is still starting it.");
}

export async function runOpen(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({
    args,
    // Keep running while the server does (the WSL shortcut needs that, see install.ts).
    options: { wait: { type: "boolean", default: false } },
    strict: true,
  });
  let record = await running();
  if (!record) {
    io.stderr("Starting revonion…");
    record = await startOnce();
  }
  const link = await launchLink(record);
  const opened = await openWindow(link);
  io.stderr(
    opened
      ? "Revonion is open. It stops when idle, or with: revonion stop"
      : `No browser could be started. Open (once, within a minute): ${link}`
  );
  if (values.wait) while (isAlive(record.pid)) await delay(5000);
  return 0;
}

/**
 * Makes sure a server runs, without opening a window, and prints where: `{"port":…,"pid":…}` on
 * stdout. For programs that use Revonion's API; they read the key from the server's record, which
 * only this user can read. A start at the same moment as another launch takes the same lock, so
 * exactly one server runs.
 */
export async function runStart(io: Io): Promise<number> {
  const record = (await running()) ?? (await startOnce());
  io.stdout(JSON.stringify({ port: record.port, pid: record.pid }));
  return 0;
}

export async function runStop(io: Io): Promise<number> {
  const record = await running();
  if (!record) {
    io.stderr("Revonion isn't running.");
    return 0;
  }
  process.kill(record.pid, "SIGTERM");
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline && isAlive(record.pid)) await delay(100);
  if (isAlive(record.pid)) throw new GenerateError(`revonion (process ${record.pid}) didn't stop.`);
  io.stderr("Stopped Revonion.");
  return 0;
}

export async function runInstall(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({ args, options: { remove: { type: "boolean", default: false } }, strict: true });
  const app = appDir();
  const icons = {
    svg: join(app, "revonion.svg"),
    png256: join(app, "icon-256.png"),
    tile512: join(app, "icon-tile-512.png"),
  };
  const installed = await install({ host: thisHost(), argv: thisCli(), icons, remove: values.remove }).catch(
    (error: unknown) => {
      throw new GenerateError(
        `Couldn't ${values.remove ? "remove" : "add"} the menu entry: ${(error as Error).message}`
      );
    }
  );
  io.stderr(
    values.remove
      ? `Removed Revonion from the app menu (${installed.paths.join(", ")}).`
      : `Added Revonion to the app menu: ${installed.paths.join(", ")}\nIt runs revonion as this shell does (run install again after moving revonion or changing Node).`
  );
  return 0;
}
