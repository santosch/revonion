import { spawn } from "node:child_process";
import type { ModelRun } from "@revonion/schema";
import { ModelError, type ModelRequest, type ModelResponse, type Runtime } from "./runtime.ts";

// Runs the user's own Claude Code headless (`claude -p`). It bills whatever that Claude Code is
// signed in with: the user's subscription, or an API key. revonion never touches credentials.
//
// The checkout is someone's PR, so nothing in it may run or steer the model: --safe-mode skips the
// repository's CLAUDE.md, hooks, skills, agents and MCP servers; --restricted ignores settings
// files (the checkout's included), removes every tool that runs code and confines file access to
// the checkout; --strict-mcp-config loads no MCP servers; the only tools are Read, Grep and Glob,
// and nothing asks for permission.

export interface ClaudeCodeOptions {
  /** The Claude Code executable (default: `claude` on the PATH). */
  command?: string;
  /**
   * Which credentials Claude Code uses: "auto" leaves its environment as it is (an
   * ANTHROPIC_API_KEY wins over the sign-in); "subscription" hides API keys from it, so it uses
   * the account it's signed in with.
   */
  billing?: "auto" | "subscription";
  /** Gives up on a run after this long (default: 20 minutes); its cost then counts as its whole budget. */
  timeoutMs?: number;
  /** The environment Claude Code starts from (default: this process's). */
  env?: NodeJS.ProcessEnv;
}

/** The model of an analysis on Claude Code that names none. */
export const DEFAULT_MODEL = "claude-opus-5-5";

const READ_ONLY_TOOLS = "Read,Grep,Glob";

/** The command line for one request; the prompt itself goes in on stdin. */
export function claudeCodeArgs(request: ModelRequest): string[] {
  return [
    "--print",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(request.schema),
    "--model",
    request.model,
    ...(request.effort ? ["--effort", request.effort] : []),
    ...(request.maxBudgetUsd !== undefined ? ["--max-budget-usd", String(request.maxBudgetUsd)] : []),
    "--system-prompt",
    request.system,
    "--tools",
    request.explore ? READ_ONLY_TOOLS : "",
    "--safe-mode",
    "--restricted",
    "--strict-mcp-config",
    "--permission-mode",
    "dontAsk",
    "--no-session-persistence",
  ];
}

/**
 * Claude Code's environment: no traces of a surrounding Claude Code session, no GitHub token (it
 * only reads the checkout); API keys hidden on request.
 */
export function claudeCodeEnv(base: NodeJS.ProcessEnv, billing: "auto" | "subscription"): NodeJS.ProcessEnv {
  const env = { ...base };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;
  if (billing === "subscription") {
    // Only the signed-in account: no API key, no cloud provider, no other endpoint.
    for (const name of [
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
      "ANTHROPIC_BASE_URL",
      "CLAUDE_CODE_USE_BEDROCK",
      "CLAUDE_CODE_USE_VERTEX",
      "CLAUDE_CODE_USE_FOUNDRY",
    ]) {
      delete env[name];
    }
  }
  return env;
}

interface ClaudeResult {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  total_cost_usd?: number;
  duration_ms?: number;
  num_turns?: number;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
  modelUsage?: Record<string, { costUSD?: number }>;
}

/** The cost record of a finished run, from what Claude Code reports. */
export function runFromResult(request: ModelRequest, result: ClaudeResult): ModelRun {
  const usage = result.usage ?? {};
  // The model that did most of the work; Claude Code may use a small one on the side.
  const [model] = Object.entries(result.modelUsage ?? {})
    .toSorted(([, a], [, b]) => (b.costUSD ?? 0) - (a.costUSD ?? 0))
    .map(([name]) => name);
  return {
    pass: request.pass,
    ...(request.label ? { label: request.label } : {}),
    model: model ?? request.model,
    costUsd: result.total_cost_usd ?? 0,
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    durationMs: result.duration_ms ?? 0,
    ...(result.num_turns !== undefined ? { turns: result.num_turns } : {}),
  };
}

/** Turns Claude Code's output into the answer, or says what went wrong. */
export function parseClaudeOutput(request: ModelRequest, stdout: string, stderr: string, code: number | null) {
  let result: ClaudeResult;
  try {
    result = JSON.parse(stdout) as ClaudeResult;
  } catch {
    const detail = (stderr || stdout).trim().slice(0, 500);
    throw new ModelError(`Claude Code ended without a result (exit code ${code})${detail ? `: ${detail}` : ""}`);
  }
  const run = runFromResult(request, result);
  if (result.is_error || result.subtype !== "success") {
    const why =
      result.subtype === "error_max_budget_usd"
        ? `it reached the budget of $${request.maxBudgetUsd}`
        : result.subtype === "error_max_structured_output_retries"
          ? "it couldn't produce an answer in the required shape"
          : (result.result?.trim() || result.subtype || "an unknown error").slice(0, 500);
    throw new ModelError(`The ${request.pass} run failed: ${why}`, run);
  }
  if (result.structured_output === undefined) {
    throw new ModelError(`The ${request.pass} run returned no structured answer`, run);
  }
  return { output: result.structured_output, run };
}

export function claudeCodeRuntime(options: ClaudeCodeOptions = {}): Runtime {
  const command = options.command ?? "claude";
  const env = claudeCodeEnv(options.env ?? process.env, options.billing ?? "auto");
  const timeoutMs = options.timeoutMs ?? 20 * 60 * 1000;
  return {
    name: "claude-code",
    defaultModel: DEFAULT_MODEL,
    run: (request, cwd, signal) =>
      new Promise<ModelResponse>((resolve, reject) => {
        signal?.throwIfAborted();
        const child = spawn(command, claudeCodeArgs(request), {
          cwd,
          env,
          stdio: ["pipe", "pipe", "pipe"],
          ...(signal ? { signal } : {}),
        });
        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
        child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
        const timer = setTimeout(() => {
          child.kill("SIGTERM");
          // One that doesn't stop is killed, so it can't keep revonion from exiting.
          setTimeout(() => child.kill("SIGKILL"), 5000).unref();
          reject(new ModelError(`The ${request.pass} run took longer than ${Math.round(timeoutMs / 60000)} minutes`));
        }, timeoutMs);
        child.on("error", (error: NodeJS.ErrnoException) => {
          clearTimeout(timer);
          // Stopped on purpose: the child got SIGTERM (and SIGKILL if it doesn't stop); the caller hears why.
          if (signal?.aborted) {
            setTimeout(() => child.kill("SIGKILL"), 5000).unref();
            return reject(signal.reason as Error);
          }
          reject(
            new ModelError(
              error.code === "ENOENT"
                ? `Claude Code (\`${command}\`) isn't installed or not on the PATH. Install it and sign in, or set ANTHROPIC_API_KEY.`
                : `Couldn't start Claude Code: ${error.message}`
            )
          );
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          try {
            resolve(parseClaudeOutput(request, stdout, stderr, code));
          } catch (error) {
            reject(error instanceof Error ? error : new ModelError(String(error)));
          }
        });
        child.stdin.on("error", () => {}); // a child that exits early closes stdin; its result says why
        child.stdin.end(request.prompt);
      }),
  };
}
