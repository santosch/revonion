import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile } from "node:fs/promises";
import type { Server } from "node:http";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  claudeCodeRuntime,
  defaultStateDir,
  GenerateError,
  octokitSource,
  onionReviewHome,
  resolveToken,
} from "@onion-review/engine";
import {
  createReviewServer,
  Generations,
  githubPrFinder,
  githubViewedFiles,
  octokitActions,
  RepoCache,
  Reviews,
  TOKEN_ENV,
} from "@onion-review/service";
import { openWindow, thisHost } from "./app-window.ts";
import type { Io } from "./cli.ts";
import { install, thisCli } from "./install.ts";
import { appLink, isUp, readRecord, removeRecord, writeRecord, type ServerRecord } from "./server-record.ts";
import { UsageError } from "./usage.ts";

// The app's commands: `serve` runs the server, `open` (plain `onion-review`) starts one in the
// background if none runs and opens the app's window, `stop` stops it, `install` adds a menu entry.

const DEFAULT_PORT = 4420;
/** A server started in the background stops after this long without the app. */
const IDLE_MS = 30 * 60_000;

/** The built app that `serve` hands to the browser. */
function appDir(): string {
  return join(dirname(fileURLToPath(import.meta.resolve("@onion-review/app/package.json"))), "dist");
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

export async function runServe(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      "port": { type: "string" },
      "state-dir": { type: "string" },
      "billing": { type: "string", default: "auto" },
      // Started by `onion-review`: any free port when the default is taken, and stop when idle.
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
  // Without a GitHub token the reviews still open; what needs GitHub says why it can't.
  const token = await resolveToken().catch((error: unknown) => error as Error);
  const stateDir = values["state-dir"] ?? defaultStateDir();
  const withToken = <T>(make: (token: string) => T): T | Error => (token instanceof Error ? token : make(token));
  if (typeof token === "string") {
    // Git (cloning and fetching for the analysis) reads it here, through the cache's credential helper.
    process.env[TOKEN_ENV] = token;
    process.env.GIT_TERMINAL_PROMPT = "0";
  }
  const generations = withToken(
    (t) =>
      new Generations({
        stateDir,
        github: octokitSource(t),
        cache: new RepoCache(join(onionReviewHome(), "cache")),
        runtime: () => claudeCodeRuntime({ billing }),
        actions: octokitActions(t),
      })
  );
  // A new key every launch: only someone who sees the link (or the record) can use this server.
  const key = randomBytes(24).toString("base64url");
  const server = createReviewServer({
    reviews: new Reviews(stateDir),
    viewed: withToken(githubViewedFiles),
    prs: withToken(githubPrFinder),
    generations,
    appDir: app,
    key,
  });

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
  await writeRecord(record);
  io.stderr(`onion-review is running. Open: ${appLink(record)}`);
  io.stderr(values.background ? "(It stops when idle, or with: onion-review stop)" : "(Ctrl+C to stop)");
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
      let lastRequest = Date.now();
      server.on("request", () => (lastRequest = Date.now()));
      const busy = () => !(generations instanceof Error) && generations.list().some((g) => g.state === "running");
      setInterval(() => {
        if (Date.now() - lastRequest > IDLE_MS && !busy()) {
          io.stderr("onion-review stops: the app hasn't been open for a while.");
          stop();
        }
      }, 60_000).unref();
    }
  });
  await removeRecord(process.pid);
  return 0;
}

/** Starts `serve --background` detached, its output in a log, and waits until it answers. */
async function startInBackground(): Promise<ServerRecord> {
  const logPath = join(onionReviewHome(), "server.log");
  await mkdir(dirname(logPath), { recursive: true });
  // The log has the link with the key in it.
  const log = await open(logPath, "a", 0o600);
  await log.chmod(0o600);
  const [node, ...cli] = thisCli();
  const child = spawn(node!, [...cli, "serve", "--background"], { detached: true, stdio: ["ignore", log.fd, log.fd] });
  child.unref();
  await log.close();
  let exited = false;
  child.once("exit", () => (exited = true));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && !exited) {
    const record = await readRecord();
    if (record && record.pid === child.pid && (await isUp(record))) return record;
    await delay(200);
  }
  const output = (await readFile(logPath, "utf8").catch(() => "")).trim().split("\n").slice(-5).join("\n");
  throw new GenerateError(`onion-review didn't start (its log: ${logPath}):\n${output}`);
}

/** The running server, if the record names one that still answers. */
async function running(): Promise<ServerRecord | null> {
  const record = await readRecord();
  return record && (await isUp(record)) ? record : null;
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
    io.stderr("Starting onion-review…");
    record = await startInBackground();
  }
  const link = appLink(record);
  const opened = await openWindow(link);
  io.stderr(
    opened
      ? "onion-review is open. It stops when idle, or with: onion-review stop"
      : `No browser could be started. Open: ${link}`
  );
  if (values.wait) while (isAlive(record.pid)) await delay(5000);
  return 0;
}

export async function runStop(io: Io): Promise<number> {
  const record = await running();
  if (!record) {
    io.stderr("onion-review isn't running.");
    return 0;
  }
  process.kill(record.pid, "SIGTERM");
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline && isAlive(record.pid)) await delay(100);
  if (isAlive(record.pid)) throw new GenerateError(`onion-review (process ${record.pid}) didn't stop.`);
  io.stderr("Stopped onion-review.");
  return 0;
}

export async function runInstall(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({ args, options: { remove: { type: "boolean", default: false } }, strict: true });
  const icon = join(appDir(), "favicon.svg");
  const installed = await install({ host: thisHost(), argv: thisCli(), icon, remove: values.remove }).catch(
    (error: unknown) => {
      throw new GenerateError(
        `Couldn't ${values.remove ? "remove" : "add"} the menu entry: ${(error as Error).message}`
      );
    }
  );
  io.stderr(
    values.remove
      ? `Removed onion-review from the app menu (${installed.paths.join(", ")}).`
      : `Added onion-review to the app menu: ${installed.paths.join(", ")}\nIt runs: ${thisCli().join(" ")} open`
  );
  return 0;
}
