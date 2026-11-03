import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  aiAnalyzer,
  claudeCodeRuntime,
  DEFAULT_MODEL,
  defaultStateDir,
  generate,
  GenerateError,
  octokitSource,
  onionReviewHome,
  resolveToken,
  VERSION,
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
import { parseBundle, type ReviewBundle } from "@onion-review/schema";
import { renderReviewHtml } from "@onion-review/viewer";

export interface Io {
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const HELP = `onion-review ${VERSION}: review large pull requests from the outside in

Usage:
  onion-review generate [options]      Review the PR of the checked-out branch
  onion-review serve [options]         Open your reviews in the browser
  onion-review html <bundle.json>      Turn a review bundle into a single HTML file

generate options:
  --pr <number>        The PR to review (default: the open PR of the current branch)
  --json               Print the bundle as JSON on stdout (progress goes to stderr)
  --html <file>        Also write the review as a single HTML file
  --state-dir <dir>    Where rounds are kept (default: onion-review's storage, see below)
  --force              Review even if the checkout isn't at the PR's head commit

  --ai                 Explain the PR and ask the questions that need a human, using your
                       Claude Code (it must be installed and signed in, or have an API key)
  --model <id>         The model (default: ${DEFAULT_MODEL})
  --billing <mode>     auto: as Claude Code decides (an ANTHROPIC_API_KEY wins over the
                       sign-in); subscription: ignore API keys, use the signed-in account
                       (default: auto)
  --max-cost <usd>     Stop spending past this estimate (default: $5 per 1,000 changed
                       lines, at least $2)

serve options:
  --port <number>      The port on localhost (default: 4420)
  --state-dir <dir>    Where rounds are kept (default: onion-review's storage)
  --billing <mode>     For analyses on this machine, as with generate (default: auto)

html options:
  --out <file>         Where to write the HTML (default: next to the bundle)

Reviews are kept in onion-review's storage: ONION_REVIEW_HOME, else ~/.local/share/onion-review
(Application Support on macOS, %APPDATA% on Windows).

Run inside the checked-out repository, on the PR's branch, with GITHUB_TOKEN set or
the GitHub CLI signed in.
`;

/** A usage mistake: printed with a hint to --help, exit code 2. */
class UsageError extends Error {}

function parsePr(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const number = Number(value.replace(/^#/, ""));
  if (!Number.isInteger(number) || number <= 0) throw new UsageError(`--pr must be a PR number, got "${value}"`);
  return number;
}

function summary(bundle: ReviewBundle, path: string, cwd: string): string {
  const harmless = bundle.groups.filter((g) => g.triage.level === "verified-harmless").length;
  const { pr, round, generator } = bundle;
  const cost = generator.runs.reduce((sum, r) => sum + r.costUsd, 0);
  return [
    `Round ${round.number} of ${pr.owner}/${pr.repo}#${pr.number}: ${bundle.files.length} file(s), ${bundle.groups.length} group(s), ${harmless} proven harmless, ${bundle.questions.length} question(s)`,
    ...(generator.runs.length > 0
      ? [
          `  cost   about $${cost.toFixed(2)} in ${generator.runs.length} model run(s) (estimated by ${generator.runtime ?? "the runtime"})`,
        ]
      : []),
    `  saved  ${relative(cwd, path) || path}`,
    `  view   onion-review html ${relative(cwd, path) || path}`,
  ].join("\n");
}

async function runGenerate(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      "pr": { type: "string" },
      "json": { type: "boolean", default: false },
      "html": { type: "string" },
      "state-dir": { type: "string" },
      "force": { type: "boolean", default: false },
      "ai": { type: "boolean", default: false },
      "model": { type: "string" },
      "billing": { type: "string", default: "auto" },
      "max-cost": { type: "string" },
    },
    strict: true,
  });
  const pr = parsePr(values.pr);
  const billing = values.billing;
  if (billing !== "auto" && billing !== "subscription") {
    throw new UsageError(`--billing must be "auto" or "subscription", got "${billing}"`);
  }
  const maxCost = values["max-cost"] === undefined ? undefined : Number(values["max-cost"].replace(/^\$/, ""));
  if (maxCost !== undefined && !(maxCost > 0 && Number.isFinite(maxCost))) {
    throw new UsageError(`--max-cost must be an amount in dollars, got "${values["max-cost"]}"`);
  }
  if (values.model !== undefined && !values.model.trim()) throw new UsageError("--model needs a model name");
  if (!values.ai && (values.model !== undefined || values["max-cost"] !== undefined || billing !== "auto")) {
    throw new UsageError("--model, --billing and --max-cost only apply with --ai");
  }
  const analyzer = values.ai
    ? aiAnalyzer({
        runtime: claudeCodeRuntime({ billing }),
        ...(values.model ? { model: values.model } : {}),
        ...(maxCost !== undefined ? { maxCostUsd: maxCost } : {}),
      })
    : undefined;
  const { bundle, path, warnings } = await generate({
    cwd: io.cwd,
    ...(analyzer ? { analyzer } : {}),
    ...(pr !== undefined ? { pr } : {}),
    ...(values["state-dir"] ? { stateDir: values["state-dir"] } : {}),
    force: values.force,
    onProgress: (message) => io.stderr(message),
  });
  for (const warning of warnings) io.stderr(`warning: ${warning}`);
  if (values.html) {
    await writeFile(values.html, await renderReviewHtml(bundle));
    io.stderr(`  html   ${values.html}`);
  }
  io.stderr(summary(bundle, path, io.cwd));
  if (values.json) io.stdout(JSON.stringify(bundle));
  return 0;
}

/** The built app that `serve` hands to the browser. */
function appDir(): string {
  return join(dirname(fileURLToPath(import.meta.resolve("@onion-review/app/package.json"))), "dist");
}

async function runServe(args: string[], io: Io): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      "port": { type: "string", default: "4420" },
      "state-dir": { type: "string" },
      "billing": { type: "string", default: "auto" },
    },
    strict: true,
  });
  const billing = values.billing;
  if (billing !== "auto" && billing !== "subscription") {
    throw new UsageError(`--billing must be "auto" or "subscription", got "${billing}"`);
  }
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new UsageError(`--port must be a port number, got "${values.port}"`);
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
  // A new key every launch: only someone who sees the link below can use this server.
  const key = randomBytes(24).toString("base64url");
  const server = createReviewServer({
    reviews: new Reviews(stateDir),
    viewed: withToken(githubViewedFiles),
    prs: withToken(githubPrFinder),
    generations: withToken(
      (t) =>
        new Generations({
          stateDir,
          github: octokitSource(t),
          cache: new RepoCache(join(onionReviewHome(), "cache")),
          runtime: () => claudeCodeRuntime({ billing }),
          actions: octokitActions(t),
        })
    ),
    appDir: app,
    key,
  });
  await new Promise<void>((started, failed) => {
    server.once("error", (error: NodeJS.ErrnoException) =>
      failed(
        error.code === "EADDRINUSE" ? new GenerateError(`Port ${port} is in use. Pick another with --port.`) : error
      )
    );
    server.listen(port, "127.0.0.1", started);
  });
  const { port: actual } = server.address() as { port: number };
  io.stderr(`onion-review is running. Open: http://127.0.0.1:${actual}/?key=${key}`);
  io.stderr("(Ctrl+C to stop)");
  if (token instanceof Error) {
    io.stderr(
      `warning: without a GitHub token, viewed files don't sync and nothing can be generated: ${token.message}`
    );
  }
  await new Promise<void>((stopped) => {
    const stop = () => server.close(() => stopped());
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
  return 0;
}

async function runHtml(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    options: { out: { type: "string" } },
    allowPositionals: true,
    strict: true,
  });
  const [input] = positionals;
  if (!input || positionals.length > 1) throw new UsageError("html needs exactly one bundle file");
  let data: unknown;
  try {
    data = JSON.parse(await readFile(input, "utf8"));
  } catch (error) {
    throw new GenerateError(`Can't read ${input}: ${(error as Error).message}`);
  }
  const parsed = parseBundle(data);
  if (!parsed.ok) throw new GenerateError(`${input} is not a valid review bundle:\n${parsed.error}`);
  const out = values.out ?? input.replace(/\.json$/i, "") + ".html";
  await writeFile(out, await renderReviewHtml(parsed.value));
  io.stderr(`Wrote ${out}`);
  return 0;
}

/** Runs the CLI and returns the exit code: 0 ok, 1 something to fix, 2 usage, 3 a bug. */
export async function run(argv: string[], io: Io): Promise<number> {
  const [command, ...args] = argv;
  try {
    switch (command) {
      case "generate":
        return await runGenerate(args, io);
      case "serve":
        return await runServe(args, io);
      case "html":
        return await runHtml(args, io);
      case "--version":
      case "-v":
        io.stdout(VERSION);
        return 0;
      case undefined:
      case "help":
      case "--help":
      case "-h":
        io.stdout(HELP);
        return 0;
      default:
        throw new UsageError(`Unknown command "${command}"`);
    }
  } catch (error) {
    if (error instanceof UsageError || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
      io.stderr(`${(error as Error).message}\nRun onion-review --help for usage.`);
      return 2;
    }
    if (error instanceof GenerateError) {
      io.stderr(error.message);
      return 1;
    }
    io.stderr(`Unexpected error: ${(error as Error).stack ?? String(error)}`);
    return 3;
  }
}
