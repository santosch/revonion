import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  aiAnalyzer,
  agentRuntime,
  generate,
  octokitSource,
  resolveToken,
  revonionHome,
  type GitHubSource,
  type PassAnswer,
} from "@revonion/engine";
import { parseBundle, type Agent, type PrRef, type WritingStyle } from "@revonion/schema";
import { RepoCache, TOKEN_ENV } from "@revonion/service";
import type { Expected } from "./match.ts";
import type { RunResult } from "./metrics.ts";

// Generating one PR several times, the way the app does on this machine: a checkout of the commit
// from Revonion's cache, the AI analysis with the user's Claude Code. Every run reviews the same
// commit as a first round: the PR's conversations are left out, since they would tell the analysis
// what reviewers already found.

/** A PR to evaluate, and what reviewers raised on it. */
export interface EvalCase {
  name: string;
  pr: PrRef;
  /** The commit to review; the PR's head when left out. Reviewers' findings belong to a commit. */
  commit?: string;
  expected: Expected[];
}

export interface RunOptions {
  runs: number;
  /** Where each run's review goes: `<out>/run-<n>/`. */
  out: string;
  /** Runs at the same time. */
  parallel: number;
  /** The coding agent that runs the analysis (default: Claude Code). */
  agent?: Agent;
  model?: string;
  /** Independent investigations per group that needs a human (the analyzer's default when left out). */
  investigations?: number;
  /** The cost limit per run in dollars (the analyzer's default when left out). */
  maxCostUsd?: number;
  style?: WritingStyle;
  log: (message: string) => void;
  signal?: AbortSignal;
}

/** The PR as GitHub has it, with `head` as its head commit and none of its conversations. */
export function pinnedSource(github: GitHubSource, head: string): GitHubSource {
  return {
    pullRequest: async (owner, repo, number) => ({ ...(await github.pullRequest(owner, repo, number)), headSha: head }),
    pullRequestForBranch: (owner, repo, branch) => github.pullRequestForBranch(owner, repo, branch),
    checks: (owner, repo, sha) => github.checks(owner, repo, sha),
    ...(github.images ? { images: github.images.bind(github) } : {}),
    reviewThreads: async () => [],
  };
}

async function readRun(dir: string, run: number): Promise<RunResult | null> {
  const file = join(dir, "bundle.json");
  if (!existsSync(file)) return null;
  const parsed = parseBundle(JSON.parse(await readFile(file, "utf8")));
  if (!parsed.ok) throw new Error(`${file} isn't a valid review: ${parsed.error}`);
  const meta = JSON.parse(await readFile(join(dir, "meta.json"), "utf8").catch(() => "{}")) as { durationMs?: number };
  return { run, bundle: parsed.value, durationMs: meta.durationMs ?? 0 };
}

/** The runs of an evaluation: those already in `out` are read, the missing ones generated. */
export async function generateRuns(evalCase: EvalCase, options: RunOptions): Promise<RunResult[]> {
  const token = await resolveToken();
  const github = octokitSource(token);
  // The cache's git reads the token from the environment (see RepoCache); the agents never get it.
  process.env[TOKEN_ENV] = token;
  const runtime = agentRuntime(options.agent);
  const { owner, repo, number } = evalCase.pr;
  const pr = await github.pullRequest(owner, repo, number);
  // The commit is written down before the first run, so runs added later review the same one even
  // when the PR moved on meanwhile.
  const caseFile = join(options.out, "case.json");
  const before = existsSync(caseFile) ? (JSON.parse(await readFile(caseFile, "utf8")) as EvalCase) : null;
  const head = evalCase.commit ?? before?.commit ?? pr.headSha;
  const pinned = pinnedSource(github, head);
  const cache = new RepoCache(join(revonionHome(), "cache"));
  await mkdir(options.out, { recursive: true });
  await writeFile(caseFile, JSON.stringify({ ...evalCase, commit: head }, null, 2));

  const generateOne = async (run: number): Promise<RunResult> => {
    const dir = join(options.out, `run-${run}`);
    const done = await readRun(dir, run);
    if (done) {
      if (done.bundle.pr.headSha !== head) {
        throw new Error(`${dir} reviews ${done.bundle.pr.headSha.slice(0, 7)}, not ${head.slice(0, 7)}.`);
      }
      options.log(`run ${run}: done before, read from ${dir}`);
      return done;
    }
    const log = (message: string) => options.log(`run ${run}: ${message}`);
    const started = Date.now();
    // Every pass's answer, so a finding can be traced: never found, or dropped by the edit pass.
    const passes: PassAnswer[] = [];
    const checkout = await cache.checkout(
      { owner, repo, number, headSha: head, baseRef: pr.baseRef },
      log,
      options.signal
    );
    try {
      const result = await generate({
        cwd: checkout.root,
        pr: number,
        repository: { owner, repo },
        stateDir: join(dir, "state"),
        github: pinned,
        analyzer: aiAnalyzer({
          runtime,
          ...(options.model ? { model: options.model } : {}),
          ...(options.investigations ? { investigations: options.investigations } : {}),
          ...(options.maxCostUsd ? { maxCostUsd: options.maxCostUsd } : {}),
          ...(options.style ? { style: options.style } : {}),
          fallBack: false,
          onPass: (answer) => passes.push(answer),
          ...(options.signal ? { signal: options.signal } : {}),
        }),
        onProgress: log,
        ...(options.signal ? { signal: options.signal } : {}),
      });
      const durationMs = Date.now() - started;
      await writeFile(join(dir, "bundle.json"), JSON.stringify(result.bundle));
      await writeFile(join(dir, "meta.json"), JSON.stringify({ durationMs, warnings: result.warnings }, null, 2));
      await writeFile(join(dir, "passes.json"), JSON.stringify(passes, null, 2));
      return { run, bundle: result.bundle, durationMs };
    } finally {
      await checkout.dispose().catch(() => undefined);
    }
  };

  // A run that fails doesn't stop the others: they're paid for already. The evaluation compares the
  // finished ones; the failed ones can be run again with the same --out.
  const results: RunResult[] = [];
  let failed = 0;
  let next = 1;
  const worker = async () => {
    while (next <= options.runs) {
      const run = next++;
      try {
        results.push(await generateOne(run));
      } catch (error) {
        options.signal?.throwIfAborted();
        failed++;
        options.log(`run ${run}: failed: ${(error as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(options.parallel, options.runs)) }, worker));
  if (results.length === 0) throw new Error("Every run failed.");
  if (failed > 0) options.log(`${failed} run(s) failed; comparing the ${results.length} that finished.`);
  return results.toSorted((a, b) => a.run - b.run);
}
