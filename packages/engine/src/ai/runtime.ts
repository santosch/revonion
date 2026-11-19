import type { ModelRun } from "@revonion/schema";

// How the analyzer reaches a model. The passes describe what they need (instructions, a schema for
// the answer, whether the model may read the repository); a runtime runs that and reports the cost.

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface ModelRequest {
  /** The analysis pass, for the cost record. */
  pass: string;
  /** What this run is about, e.g. the group it investigates. */
  label?: string;
  system: string;
  prompt: string;
  /** JSON Schema (draft-07) the answer must match. */
  schema: Record<string, unknown>;
  /** Whether the model may read the repository (read-only: read, search, list); otherwise no tools. */
  explore: boolean;
  model: string;
  effort?: Effort;
  /** Ends the run once its estimated cost passes this. */
  maxBudgetUsd?: number;
}

export interface ModelResponse {
  /** The answer, matching the request's schema (still to be parsed by the pass). */
  output: unknown;
  run: ModelRun;
}

export interface Runtime {
  name: string;
  /** The model when the analysis names none. */
  defaultModel: string;
  /**
   * Runs one request with `cwd` (the checked-out repository) as the model's working directory;
   * `signal` stops it.
   */
  run(request: ModelRequest, cwd: string, signal?: AbortSignal): Promise<ModelResponse>;
}

/** A run that failed. Carries its cost when the runtime reported one, so it still gets recorded. */
export class ModelError extends Error {
  readonly run: ModelRun | undefined;

  constructor(message: string, run?: ModelRun) {
    super(message);
    this.run = run;
  }
}

/** The environment variable Revonion keeps the GitHub token in for git (see the service's repo cache). */
export const TOKEN_ENV = "REVONION_GITHUB_TOKEN";

/**
 * A coding agent's environment: no traces of a surrounding agent session, and no GitHub token (the
 * agent only reads the checkout).
 */
export function agentEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...base };
  for (const name of ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "GITHUB_TOKEN", "GH_TOKEN", TOKEN_ENV]) delete env[name];
  return env;
}
