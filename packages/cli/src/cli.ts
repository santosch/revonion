import { readFile, writeFile } from "node:fs/promises";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { agentRuntime, aiAnalyzer, DEFAULT_MODEL, generate, GenerateError, VERSION } from "@revonion/engine";
import { AGENTS, isAgent, isWritingStyle, parseBundle, WRITING_STYLES, type ReviewBundle } from "@revonion/schema";
import { renderReviewHtml } from "@revonion/viewer";
import { runLocalApp, runServe, runStart } from "./app-commands.ts";
import { UsageError } from "./usage.ts";

export interface Io {
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const HELP = `revonion ${VERSION}: review large pull requests from the outside in

Usage:
  revonion                         Open the app in its own window (starts it if needed)
  revonion start                   Start the app's server without a window (if none runs) and
                                   print where it is: {"port":…,"pid":…}; for other programs,
                                   which read its key from server.json in Revonion's storage
  revonion stop                    Stop the app's server
  revonion status                  Whether the app's server runs, and where
  revonion install [--remove]      Add Revonion to the system's app menu
  revonion generate [options]      Review the PR of the checked-out branch
  revonion serve [options]         Run the app's server in this terminal
  revonion html <bundle.json>      Turn a review bundle into a single HTML file

generate options:
  --pr <number>        The PR to review (default: the open PR of the current branch)
  --json               Print the bundle as JSON on stdout (progress goes to stderr)
  --html <file>        Also write the review as a single HTML file
  --state-dir <dir>    Where rounds are kept (default: Revonion's storage, see below)
  --force              Review even if the checkout isn't at the PR's head commit

  --ai                 Explain the PR and ask the questions that need a human, using your
                       coding agent (installed and signed in, or with an API key)
  --agent <agent>      claude-code (default) or codex
  --model <id>         The model (default: ${DEFAULT_MODEL} on Claude Code, Codex's own on Codex)
  --billing <mode>     Claude Code only. auto: as Claude Code decides (an ANTHROPIC_API_KEY wins over the
                       sign-in); subscription: ignore API keys, use the signed-in account
                       (default: auto)
  --max-cost <usd>     Stop spending past this estimate (default: $5 per 1,000 changed
                       lines, at least $2)
  --style <style>      How the texts are written: ste (Simplified Technical English, short
                       sentences, default), detailed, or caveman

serve options:
  --port <number>      The port on localhost (default: 4420; plain revonion takes a free
                       one when that's taken)
  --state-dir <dir>    Where rounds are kept (default: Revonion's storage)
  --billing <mode>     For analyses on this machine, as with generate (default: auto)

html options:
  --out <file>         Where to write the HTML (default: next to the bundle)

Reviews are kept in Revonion's storage: REVONION_HOME, else ~/.local/share/revonion
(Application Support on macOS, %APPDATA% on Windows).

Run inside the checked-out repository, on the PR's branch, with GITHUB_TOKEN set or
the GitHub CLI signed in.
`;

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
    `  view   revonion html ${relative(cwd, path) || path}`,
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
      "agent": { type: "string" },
      "model": { type: "string" },
      "billing": { type: "string", default: "auto" },
      "max-cost": { type: "string" },
      "style": { type: "string" },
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
  const agent = values.agent;
  if (agent !== undefined && !isAgent(agent)) {
    throw new UsageError(`--agent must be one of ${AGENTS.join(", ")}, got "${agent}"`);
  }
  const style = values.style;
  if (style !== undefined && !isWritingStyle(style)) {
    throw new UsageError(`--style must be one of ${WRITING_STYLES.join(", ")}, got "${style}"`);
  }
  if (
    !values.ai &&
    (agent !== undefined ||
      values.model !== undefined ||
      values["max-cost"] !== undefined ||
      billing !== "auto" ||
      style !== undefined)
  ) {
    throw new UsageError("--agent, --model, --billing, --max-cost and --style only apply with --ai");
  }
  const analyzer = values.ai
    ? aiAnalyzer({
        runtime: agentRuntime(agent, { billing }),
        ...(values.model ? { model: values.model } : {}),
        ...(maxCost !== undefined ? { maxCostUsd: maxCost } : {}),
        ...(style !== undefined ? { style } : {}),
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
      case undefined:
        return await runLocalApp("open", []);
      case "open":
      case "stop":
      case "status":
      case "install":
        return await runLocalApp(command, args);
      case "serve":
        return await runServe(args, io);
      case "start":
        return await runStart(io);
      case "html":
        return await runHtml(args, io);
      case "--version":
      case "-v":
        io.stdout(VERSION);
        return 0;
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
      io.stderr(`${(error as Error).message}\nRun revonion --help for usage.`);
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
