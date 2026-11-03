import { randomUUID } from "node:crypto";
import {
  aiAnalyzer,
  basicAnalyzer,
  generate,
  isPrRef,
  type Analyzer,
  type GitHubSource,
  type Runtime,
} from "@onion-review/engine";
import type { PrRef, ReviewBundle } from "@onion-review/schema";
import { generateInActions, type ActionsApi } from "./actions.ts";
import type { RepoCache } from "./repo-cache.ts";

// Generating a PR's review from the app: on this machine (in a checkout from the repository cache)
// or in GitHub Actions. Each generation keeps a log for the app to show while it runs; they live
// as long as the server.

export type Runner = "local" | "github-actions";

export interface GenerationRequest {
  pr: PrRef;
  runner: Runner;
  /** Explain and ask with the AI analyzer, or only sort. */
  ai: boolean;
  model?: string;
  maxCostUsd?: number;
}

export interface Generation {
  id: string;
  pr: PrRef;
  runner: Runner;
  ai: boolean;
  state: "running" | "done" | "failed";
  log: { at: string; message: string }[];
  startedAt: string;
  finishedAt?: string;
  /** The round it made. */
  round?: number;
  /** What the analysis cost, as estimated. */
  costUsd?: number;
  error?: string;
}

export interface GenerationDeps {
  stateDir: string;
  github: GitHubSource;
  cache: RepoCache;
  /** The runtime for AI analyses on this machine. */
  runtime: () => Runtime;
  /** GitHub Actions, or why it can't be used. */
  actions: ActionsApi | Error;
  now?: () => Date;
}

/** A PR that is already being generated. */
export class GenerationBusy extends Error {}

/** How many finished generations are remembered. */
const KEEP = 20;

export class Generations {
  readonly #deps: GenerationDeps;
  readonly #all = new Map<string, Generation>();

  constructor(deps: GenerationDeps) {
    this.#deps = deps;
  }

  /** Newest first. */
  list(): Generation[] {
    return [...this.#all.values()].reverse();
  }

  get(id: string): Generation | undefined {
    return this.#all.get(id);
  }

  /** Starts a generation; it runs in the background, its state and log show how it goes. */
  start(request: GenerationRequest): Generation {
    if (!isPrRef(request.pr)) throw new TypeError("Not a GitHub PR.");
    const { owner, repo, number } = request.pr;
    const busy = this.list().find(
      (g) => g.state === "running" && g.pr.owner === owner && g.pr.repo === repo && g.pr.number === number
    );
    if (busy) throw new GenerationBusy(`${owner}/${repo}#${number} is already being generated.`);
    const now = this.#deps.now ?? (() => new Date());
    const generation: Generation = {
      id: randomUUID(),
      pr: { owner, repo, number },
      runner: request.runner,
      ai: request.ai,
      state: "running",
      log: [],
      startedAt: now().toISOString(),
    };
    this.#all.set(generation.id, generation);
    this.#forgetOld();
    const log = (message: string) => generation.log.push({ at: now().toISOString(), message });
    const work = request.runner === "local" ? this.#local(request, log) : this.#inActions(request, generation.id, log);
    work.then(
      (bundle) => {
        generation.state = "done";
        generation.round = bundle.round.number;
        generation.costUsd = bundle.generator.runs.reduce((sum, run) => sum + run.costUsd, 0);
        generation.finishedAt = now().toISOString();
        log(`Done: round ${bundle.round.number}, ${bundle.questions.length} question(s).`);
      },
      (error: unknown) => {
        generation.state = "failed";
        generation.error = (error as Error).message;
        generation.finishedAt = now().toISOString();
      }
    );
    return generation;
  }

  #forgetOld() {
    const finished = this.list().filter((g) => g.state !== "running");
    for (const old of finished.slice(KEEP)) this.#all.delete(old.id);
  }

  async #local(request: GenerationRequest, log: (message: string) => void): Promise<ReviewBundle> {
    const { github, cache, stateDir } = this.#deps;
    const { owner, repo, number } = request.pr;
    log(`Reading ${owner}/${repo}#${number} from GitHub…`);
    const pr = await github.pullRequest(owner, repo, number);
    const checkout = await cache.checkout({ owner, repo, number, headSha: pr.headSha, baseRef: pr.baseRef }, log);
    try {
      const analyzer: Analyzer = request.ai
        ? aiAnalyzer({
            runtime: this.#deps.runtime(),
            ...(request.model ? { model: request.model } : {}),
            ...(request.maxCostUsd !== undefined ? { maxCostUsd: request.maxCostUsd } : {}),
          })
        : basicAnalyzer;
      const result = await generate({
        cwd: checkout.root,
        pr: number,
        repository: { owner, repo },
        stateDir,
        github,
        analyzer,
        onProgress: log,
      });
      for (const warning of result.warnings) log(`warning: ${warning}`);
      return result.bundle;
    } finally {
      await checkout
        .dispose()
        .catch((error: unknown) => log(`warning: couldn't remove the checkout: ${(error as Error).message}`));
    }
  }

  async #inActions(request: GenerationRequest, id: string, log: (message: string) => void): Promise<ReviewBundle> {
    const { actions, stateDir } = this.#deps;
    if (actions instanceof Error) throw actions;
    if (!request.ai) throw new Error("GitHub Actions runs the AI analysis; sorting without AI runs on this machine.");
    return generateInActions(actions, request.pr, {
      request: id,
      stateDir,
      log,
      ...(request.model ? { model: request.model } : {}),
      ...(request.maxCostUsd !== undefined ? { maxCostUsd: request.maxCostUsd } : {}),
    });
  }
}
