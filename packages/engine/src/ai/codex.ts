import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Agent, ModelRun } from "@revonion/schema";
import { claudeCodeRuntime } from "./claude-code.ts";
import { agentEnv, ModelError, type Effort, type ModelRequest, type ModelResponse, type Runtime } from "./runtime.ts";

// Runs the user's own Codex CLI headless (`codex exec`). It bills whatever that Codex is signed in
// with (a ChatGPT plan or an API key); revonion never touches credentials.
//
// The checkout is someone's PR, so nothing in it may run or steer the model: the sandbox is
// read-only (commands can't change anything or reach the network), and those commands get only the
// basic environment variables; passes that don't read the repository get no commands at all; the
// user's config.toml (its MCP servers, trusted projects, profiles) and execpolicy rules aren't
// loaded, so a project config in the checkout isn't trusted either; the checkout's AGENTS.md isn't
// read; the session isn't kept. Unlike Claude Code's --restricted, Codex's sandbox doesn't confine
// reading to the checkout: its commands can read whatever the user can.
//
// Codex has no cost limit per run and reports tokens, not dollars: its runs count $0 against the
// analysis's cost limit, and their tokens are recorded.

export interface CodexOptions {
  /** The Codex executable (default: `codex` on the PATH). */
  command?: string;
  /** Gives up on a run after this long (default: 20 minutes). */
  timeoutMs?: number;
  /** The environment Codex starts from (default: this process's). */
  env?: NodeJS.ProcessEnv;
}

/** The model of an analysis on Codex that names none: Codex's own default. */
export const CODEX_DEFAULT_MODEL = "codex default";

/** Codex's reasoning efforts; it has no "max". */
const EFFORT: Record<Effort, string> = { low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "xhigh" };

/** Schema keywords whose value names subschemas, not keywords. */
const NAMED_SUBSCHEMAS = new Set(["properties", "$defs", "definitions"]);

/**
 * The schema as OpenAI's structured output takes it: every object closed and all its properties
 * required (ours are all required already), without the keywords it doesn't take (`$schema`,
 * `default`).
 */
export function strictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(strictSchema);
  if (typeof schema !== "object" || schema === null) return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === "$schema" || key === "default") continue;
    out[key] =
      NAMED_SUBSCHEMAS.has(key) && typeof value === "object" && value !== null
        ? Object.fromEntries(
            Object.entries(value as Record<string, unknown>).map(([name, sub]) => [name, strictSchema(sub)])
          )
        : strictSchema(value);
  }
  if (out.type === "object" && typeof out.properties === "object" && out.properties !== null) {
    out.required = Object.keys(out.properties);
    out.additionalProperties = false;
  }
  return out;
}

/** The command line for one request; the prompt goes in on stdin. */
export function codexArgs(request: ModelRequest, cwd: string, schemaFile: string, answerFile: string): string[] {
  return [
    "exec",
    "--sandbox",
    "read-only",
    "--ephemeral",
    "--ignore-user-config",
    "--ignore-rules",
    "--skip-git-repo-check",
    "--color",
    "never",
    "--json",
    "--output-schema",
    schemaFile,
    "--output-last-message",
    answerFile,
    "-c",
    "project_doc_max_bytes=0",
    // Its commands see only the basic variables (HOME, PATH, …), none of the environment's secrets.
    "-c",
    "shell_environment_policy.inherit=core",
    // A pass that answers from its material alone gets no way to run commands at all.
    ...(request.explore ? [] : ["--disable", "shell_tool", "--disable", "unified_exec"]),
    ...(request.effort ? ["-c", `model_reasoning_effort=${EFFORT[request.effort]}`] : []),
    // Codex's own default model unless the analysis names one.
    ...(request.model !== CODEX_DEFAULT_MODEL ? ["--model", request.model] : []),
    "--cd",
    cwd,
    "-",
  ];
}

/** What Codex reads on stdin: the pass's instructions, then its material. */
export function codexPrompt(request: ModelRequest): string {
  const tools = request.explore
    ? "Your read-only tools are commands that read the repository in the working directory (ls, cat, sed, rg, git show, git log)."
    : "Answer from the material below alone.";
  return [`<instructions>\n${request.system}\n\n${tools}\n</instructions>`, request.prompt].join("\n\n");
}

interface CodexEvent {
  type?: string;
  usage?: {
    input_tokens?: number;
    cached_input_tokens?: number;
    cache_write_input_tokens?: number;
    output_tokens?: number;
    reasoning_output_tokens?: number;
  };
  item?: { type?: string };
  message?: string;
  error?: { message?: string };
}

/** The cost record of a run, from Codex's events: its tokens (Codex reports no cost). */
export function runFromEvents(request: ModelRequest, events: CodexEvent[], durationMs: number): ModelRun {
  const sum = (key: keyof NonNullable<CodexEvent["usage"]>) =>
    events.reduce((n, e) => n + (e.type === "turn.completed" ? (e.usage?.[key] ?? 0) : 0), 0);
  const cached = sum("cached_input_tokens");
  return {
    pass: request.pass,
    ...(request.label ? { label: request.label } : {}),
    model: request.model,
    costUsd: 0,
    inputTokens: sum("input_tokens") - cached,
    outputTokens: sum("output_tokens") + sum("reasoning_output_tokens"),
    cacheReadTokens: cached,
    cacheWriteTokens: sum("cache_write_input_tokens"),
    durationMs,
    turns: events.filter((e) => e.item?.type === "command_execution" && e.type === "item.completed").length + 1,
  };
}

/** Turns Codex's events and answer into the answer, or says what went wrong. */
export function parseCodexOutput(
  request: ModelRequest,
  stdout: string,
  answer: string | null,
  stderr: string,
  code: number | null,
  durationMs: number
): ModelResponse {
  const events = stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as CodexEvent];
      } catch {
        return [];
      }
    });
  const run = runFromEvents(request, events, durationMs);
  const failure = events.find((e) => e.type === "error" || e.type === "turn.failed");
  if (code !== 0 || failure || answer === null) {
    const why = (failure?.error?.message ?? failure?.message ?? stderr.trim()).slice(0, 500);
    throw new ModelError(`The ${request.pass} run failed (exit code ${code})${why ? `: ${why}` : ""}`, run);
  }
  try {
    return { output: JSON.parse(answer) as unknown, run };
  } catch {
    throw new ModelError(`The ${request.pass} run returned no structured answer`, run);
  }
}

/**
 * The runtime of a coding agent on this machine. `billing` is Claude Code's (Codex uses what it's
 * signed in with); `env` is the agent's environment.
 */
export function agentRuntime(
  agent: Agent = "claude-code",
  options: { billing?: "auto" | "subscription"; env?: NodeJS.ProcessEnv } = {}
): Runtime {
  return agent === "codex"
    ? codexRuntime(options.env ? { env: options.env } : {})
    : claudeCodeRuntime({
        ...(options.billing ? { billing: options.billing } : {}),
        ...(options.env ? { env: options.env } : {}),
      });
}

export function codexRuntime(options: CodexOptions = {}): Runtime {
  const command = options.command ?? "codex";
  const env = agentEnv(options.env ?? process.env);
  const timeoutMs = options.timeoutMs ?? 20 * 60 * 1000;
  return {
    name: "codex",
    defaultModel: CODEX_DEFAULT_MODEL,
    async run(request, cwd, signal) {
      signal?.throwIfAborted();
      // The schema goes to Codex as a file; the answer comes back as one.
      const dir = await mkdtemp(join(tmpdir(), "revonion-codex-"));
      const schemaFile = join(dir, "schema.json");
      const answerFile = join(dir, "answer.json");
      await writeFile(schemaFile, JSON.stringify(strictSchema(request.schema)));
      const started = Date.now();
      try {
        const { stdout, stderr, code } = await new Promise<{ stdout: string; stderr: string; code: number | null }>(
          (resolve, reject) => {
            const child = spawn(command, codexArgs(request, cwd, schemaFile, answerFile), {
              cwd,
              env,
              stdio: ["pipe", "pipe", "pipe"],
              ...(signal ? { signal } : {}),
            });
            let out = "";
            let err = "";
            child.stdout.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));
            child.stderr.setEncoding("utf8").on("data", (chunk: string) => (err += chunk));
            const timer = setTimeout(() => {
              child.kill("SIGTERM");
              setTimeout(() => child.kill("SIGKILL"), 5000).unref();
              reject(
                new ModelError(`The ${request.pass} run took longer than ${Math.round(timeoutMs / 60000)} minutes`)
              );
            }, timeoutMs);
            child.on("error", (error: NodeJS.ErrnoException) => {
              clearTimeout(timer);
              if (signal?.aborted) {
                setTimeout(() => child.kill("SIGKILL"), 5000).unref();
                return reject(signal.reason as Error);
              }
              reject(
                new ModelError(
                  error.code === "ENOENT"
                    ? `Codex (\`${command}\`) isn't installed or not on the PATH. Install it and sign in.`
                    : `Couldn't start Codex: ${error.message}`
                )
              );
            });
            child.on("close", (exit) => {
              clearTimeout(timer);
              resolve({ stdout: out, stderr: err, code: exit });
            });
            child.stdin.on("error", () => {}); // a child that exits early closes stdin; its result says why
            child.stdin.end(codexPrompt(request));
          }
        );
        const answer = await readFile(answerFile, "utf8").catch(() => null);
        return parseCodexOutput(request, stdout, answer, stderr, code, Date.now() - started);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
