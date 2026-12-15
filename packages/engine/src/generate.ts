import { parseBundle, SCHEMA_VERSION, type ReviewBundle, type ReviewBundleInput } from "@revonion/schema";
import { basicAnalyzer, decisionsOf, type Analyzer } from "./analyzer.ts";
import { proofFor } from "./classify.ts";
import { collectDependencyChanges } from "./dependencies.ts";
import { collectDiff, whitespaceOnlyFiles } from "./diff.ts";
import { collectCodeFacts } from "./code-facts/collect.ts";
import type { LanguagePlugin } from "./code-facts/plugins.ts";
import { findUsages } from "./usages.ts";
import { Git } from "./git.ts";
import {
  embedScreenshots,
  octokitSource,
  parseRemote,
  resolveToken,
  screenshotsFrom,
  type GitHubSource,
} from "./github.ts";
import { defaultStateDir, nextRound, StateDir } from "./state.ts";
import { VERSION } from "./version.ts";

/** A problem the user can fix; the CLI prints these without a stack trace. */
export class GenerateError extends Error {}

export interface GenerateOptions {
  /** Anywhere inside the checked-out repository. */
  cwd: string;
  /** The PR number; defaults to the open PR of the current branch. */
  pr?: number;
  /** The PR's repository; defaults to the checkout's `origin` remote. */
  repository?: { owner: string; repo: string };
  /** Where rounds are kept; defaults to revonion's own storage (see `defaultStateDir`). */
  stateDir?: string;
  /** Generate even if the checkout isn't at the PR's head commit. */
  force?: boolean;
  analyzer?: Analyzer;
  github?: GitHubSource;
  now?: Date;
  onProgress?: (message: string) => void;
  /** The languages whose servers are asked about types and declarations; defaults to all with a plugin. */
  languages?: LanguagePlugin[];
  /** Stops the generation; nothing is saved. (The analyzer takes its own, see `aiAnalyzer`.) */
  signal?: AbortSignal;
}

export interface GenerateResult {
  bundle: ReviewBundle;
  /** Where the bundle was saved. */
  path: string;
  warnings: string[];
}

export async function generate(options: GenerateOptions): Promise<GenerateResult> {
  const progress = options.onProgress ?? (() => {});
  const warnings: string[] = [];
  const git = new Git(options.cwd, options.signal);
  const root = await git.root().catch(() => {
    throw new GenerateError(`${options.cwd} is not inside a git repository.`);
  });
  const repo = new Git(root, options.signal);

  const remote = options.repository ?? parseRemote(await repo.remoteUrl().catch(() => ""));
  if (!remote) throw new GenerateError("The repository's origin remote is not on github.com.");
  const github = options.github ?? octokitSource(await resolveToken());

  let number = options.pr;
  if (number === undefined) {
    const branch = await repo.currentBranch();
    if (!branch) throw new GenerateError("HEAD is detached; pass the PR number with --pr.");
    progress(`Looking up the PR for branch ${branch}…`);
    number = (await github.pullRequestForBranch(remote.owner, remote.repo, branch)) ?? undefined;
    if (number === undefined) {
      throw new GenerateError(`No open PR for branch ${branch}. Open one (a draft is fine) or pass --pr.`);
    }
  }

  progress(`Reading ${remote.owner}/${remote.repo}#${number} from GitHub…`);
  const fetched = await github.pullRequest(remote.owner, remote.repo, number);

  // The review is about the PR's code, so the checkout has to be exactly that commit.
  const head = await repo.head();
  if (head !== fetched.headSha) {
    const message = `The checkout is at ${head.slice(0, 7)}, but the PR's head is ${fetched.headSha.slice(0, 7)}. Check out ${fetched.headRef} and pull (or push your local commits).`;
    if (!options.force) throw new GenerateError(message);
    if (options.analyzer?.readsCheckout) {
      throw new GenerateError(`${message} The AI analysis reads the checkout, so --force can't be used with it.`);
    }
    warnings.push(`${message} Continuing because of --force; the review shows the PR's commits.`);
  }
  for (const sha of [fetched.baseSha, fetched.headSha]) {
    if (!(await repo.hasCommit(sha))) {
      throw new GenerateError(
        `Commit ${sha.slice(0, 7)} isn't available locally. Run: git fetch origin ${fetched.baseRef} ${fetched.headRef}`
      );
    }
  }
  const dirty = await repo.dirtyFiles();
  if (dirty.length > 0) {
    warnings.push(
      `${dirty.length} file(s) have uncommitted changes. The diff ignores them, but anything reading the checkout sees them.`
    );
  }

  // Like GitHub: the changes since the branch left its base.
  progress("Reading the diff…");
  const base = await repo.mergeBase(fetched.baseSha, fetched.headSha);
  const pr = { ...fetched, mergeBaseSha: base };
  // Which files are generated says the base branch as it is now: the PR can't change that.
  const { files, omitted, generated } = await collectDiff(repo, base, pr.headSha, fetched.baseSha);
  const whitespaceOnly = await whitespaceOnlyFiles(repo, base, pr.headSha, files);
  const proofs = new Map(
    files.flatMap((file) => {
      const proof = proofFor(file, whitespaceOnly, generated);
      return proof ? [[file.path, proof] as const] : [];
    })
  );
  const dependencyChanges = await collectDependencyChanges(repo, root, base, pr.headSha, files);
  progress("Looking up where the new functions are used…");
  const searched = await findUsages(repo, pr.headSha, files).catch((error: unknown) => {
    warnings.push(`Where the new functions are used couldn't be looked up: ${(error as Error).message}`);
    return [];
  });
  // Language servers read the checkout, so only when it is the PR's head; files with uncommitted
  // changes aren't the PR's.
  const { facts: codeFacts, usages } =
    head === pr.headSha
      ? await collectCodeFacts({
          root,
          files,
          skip: new Set(dirty),
          ...(options.signal ? { signal: options.signal } : {}),
          usages: searched,
          ...(options.languages ? { plugins: options.languages } : {}),
          progress,
        }).then(
          (result) => {
            warnings.push(...result.notes);
            return result;
          },
          (error: unknown) => {
            warnings.push(`Types and declarations couldn't be read: ${(error as Error).message}`);
            return { facts: undefined, usages: searched };
          }
        )
      : { facts: undefined, usages: searched };

  progress("Reading CI checks…");
  const evidence = await github.checks(pr.owner, pr.repo, pr.headSha);

  const state = new StateDir(options.stateDir ?? defaultStateDir());
  const previous = await state.latest(pr);
  const analyzer = options.analyzer ?? basicAnalyzer;
  progress(`Analysing ${files.length} file(s) (${analyzer.name})…`);
  const found = screenshotsFrom(pr.body);
  if (found.length > 0) progress(`Downloading ${found.length} image(s) of the description…`);
  const { screenshots, missing } = await embedScreenshots(found, github, pr).catch(() => ({
    screenshots: found,
    missing: found.length,
  }));
  if (missing > 0) {
    warnings.push(`${missing} image(s) of the description couldn't be downloaded; the review links to them on GitHub.`);
  }
  // What the reviewer decided in every earlier round, and the warnings they handled in the last one.
  const rounds = [];
  for (let n = 1; previous && n <= previous.round.number; n++) {
    const bundle = n === previous.round.number ? previous : await state.round(pr, n);
    if (bundle) rounds.push({ bundle, answers: await state.answers(pr, n) });
  }
  const handledWarnings = rounds.at(-1)?.answers?.warnings.map((w) => w.warningId) ?? [];
  const threads =
    (await github.reviewThreads?.(pr.owner, pr.repo, pr.number).catch((error: unknown) => {
      warnings.push(
        `The PR's review conversations couldn't be read, so feedback isn't checked: ${(error as Error).message}`
      );
      return [];
    })) ?? [];
  const analysis = await analyzer.analyze({
    pr,
    files,
    omitted,
    proofs,
    dependencyChanges,
    evidence,
    screenshots,
    root,
    ...(previous ? { previous } : {}),
    decided: decisionsOf(rounds),
    handledWarnings,
    threads,
    progress,
  });
  warnings.push(...(analysis.warnings ?? []));

  const input: ReviewBundleInput = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: (options.now ?? new Date()).toISOString(),
    generator: {
      name: "revonion",
      version: VERSION,
      ...(analysis.model ? { model: analysis.model } : {}),
      ...(analysis.runtime ? { runtime: analysis.runtime } : {}),
      ...(analysis.style ? { style: analysis.style } : {}),
      runs: analysis.runs ?? [],
    },
    pr,
    round: nextRound(previous, pr.headSha),
    files,
    omitted,
    groups: analysis.groups,
    layers: analysis.layers,
    questions: analysis.questions,
    warnings: analysis.codeWarnings ?? [],
    evidence,
    feedbackChecks: analysis.feedbackChecks,
    usages,
    ...(codeFacts ? { codeFacts } : {}),
  };
  const parsed = parseBundle(input);
  if (!parsed.ok) throw new Error(`The generated bundle is invalid (a bug in revonion):\n${parsed.error}`);
  options.signal?.throwIfAborted();
  const path = await state.save(parsed.value);
  return { bundle: parsed.value, path, warnings };
}
