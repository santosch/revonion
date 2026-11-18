import { randomUUID } from "node:crypto";
import {
  aiAnalyzer,
  basicAnalyzer,
  generate,
  isPrRef,
  StateDir,
  type Analyzer,
  type GitHubSource,
  type Runtime,
} from "@revonion/engine";
import type { Agent, AnalysisSettings, Generation, PrRef, ReviewBundle, Runner } from "@revonion/schema";
import { generateInActions, type ActionsApi } from "./actions.ts";
import type { RepoCache } from "./repo-cache.ts";

// Generating a PR's review from the app: on this machine (in a checkout from the repository cache)
// or in GitHub Actions. Each generation keeps a log for the app to show while it runs; they live
// as long as the server.

export interface GenerationRequest {
  pr: PrRef;
  runner: Runner;
  /** Explain and ask with the AI analyzer, or only sort. */
  ai: boolean;
  settings?: AnalysisSettings;
}

export interface GenerationDeps {
  stateDir: string;
  github: GitHubSource;
  cache: RepoCache;
  /** The runtime for AI analyses on this machine, for the agent a generation asks for (default: Claude Code). */
  runtime: (agent?: Agent) => Runtime;
  /** GitHub Actions, or why it can't be used. */
  actions: ActionsApi | Error;
  now?: () => Date;
}

/** A PR that is already being generated. */
export class GenerationBusy extends Error {}

/** A generation that isn't running (any more), so it can't be cancelled. */
export class NotRunning extends Error {}

/** A new round that would only regenerate the newest one: the PR's head is the commit it covers. */
export class RoundCovered extends Error {}

/** How many finished generations are remembered. */
const KEEP = 20;

export class Generations {
  readonly #deps: GenerationDeps;
  readonly #all = new Map<string, Generation>();
  /** Stops the running generations, by id. */
  readonly #stops = new Map<string, AbortController>();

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

  /**
   * Refuses a new round the newest one already covers: the PR's head, read from GitHub now, is the
   * commit that round reviewed. Nothing is spent before this check.
   */
  async checkNewRound(pr: PrRef): Promise<void> {
    const { owner, repo, number } = pr;
    const [current, latest] = await Promise.all([
      this.#deps.github.pullRequest(owner, repo, number),
      new StateDir(this.#deps.stateDir).latest(pr),
    ]);
    if (latest && latest.pr.headSha === current.headSha) {
      throw new RoundCovered(
        `Round ${latest.round.number} already covers ${current.headSha.slice(0, 7)}, the PR's newest commit.`
      );
    }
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
    const log = (message: string, error = false) =>
      generation.log.push({ at: now().toISOString(), message, ...(error ? { error: true as const } : {}) });
    const stop = new AbortController();
    this.#stops.set(generation.id, stop);
    const work =
      request.runner === "local"
        ? this.#local(request, log, stop.signal)
        : this.#inActions(request, generation.id, log, stop.signal);
    work
      .then(
        (bundle) => {
          generation.state = "done";
          generation.round = bundle.round.number;
          generation.costUsd = bundle.generator.runs.reduce((sum, run) => sum + run.costUsd, 0);
          generation.finishedAt = now().toISOString();
          log(`Done: round ${bundle.round.number}, ${bundle.questions.length} question(s).`);
        },
        (error: unknown) => {
          generation.finishedAt = now().toISOString();
          if (stop.signal.aborted) {
            generation.state = "cancelled";
            log("Cancelled.");
            return;
          }
          generation.state = "failed";
          generation.error = error instanceof Error ? error.message : String(error);
          log(generation.error, true);
        }
      )
      .finally(() => this.#stops.delete(generation.id));
    return generation;
  }

  /** Stops a running generation: its git and Claude Code processes, or its GitHub Actions run. */
  cancel(id: string): Generation | undefined {
    const generation = this.#all.get(id);
    if (!generation) return undefined;
    const stop = this.#stops.get(id);
    if (generation.state !== "running" || !stop) throw new NotRunning("This generation isn't running.");
    generation.log.push({ at: (this.#deps.now?.() ?? new Date()).toISOString(), message: "Cancelling…" });
    stop.abort(new Error("Cancelled."));
    return generation;
  }

  #forgetOld() {
    const finished = this.list().filter((g) => g.state !== "running");
    for (const old of finished.slice(KEEP)) this.#all.delete(old.id);
  }

  async #local(request: GenerationRequest, log: (message: string) => void, signal: AbortSignal): Promise<ReviewBundle> {
    const { github, cache, stateDir } = this.#deps;
    const { owner, repo, number } = request.pr;
    log(`Reading ${owner}/${repo}#${number} from GitHub…`);
    const pr = await github.pullRequest(owner, repo, number);
    const checkout = await cache.checkout(
      { owner, repo, number, headSha: pr.headSha, baseRef: pr.baseRef },
      log,
      signal
    );
    const { agent, ...settings } = request.settings ?? {};
    try {
      const analyzer: Analyzer = request.ai
        ? aiAnalyzer({
            runtime: this.#deps.runtime(agent),
            ...settings,
            signal,
            // Asked for an AI review: one without it would only look like one.
            fallBack: false,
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
        signal,
      });
      for (const warning of result.warnings) log(`warning: ${warning}`);
      return result.bundle;
    } finally {
      await checkout
        .dispose()
        .catch((error: unknown) => log(`warning: couldn't remove the checkout: ${(error as Error).message}`));
    }
  }

  async #inActions(
    request: GenerationRequest,
    id: string,
    log: (message: string) => void,
    signal: AbortSignal
  ): Promise<ReviewBundle> {
    const { actions, stateDir } = this.#deps;
    if (actions instanceof Error) throw actions;
    if (!request.ai) throw new Error("GitHub Actions runs the AI analysis; sorting without AI runs on this machine.");
    return generateInActions(actions, request.pr, {
      request: id,
      stateDir,
      log,
      settings: request.settings ?? {},
      signal,
    });
  }
}
