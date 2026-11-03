import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Git } from "@onion-review/engine";
import type { PrRef } from "@onion-review/schema";

// Checkouts for the analysis, without touching the user's own working copies: one slim clone per
// repository (commits and trees; file contents come when needed), and for every run a temporary
// worktree at exactly the PR's head commit, removed when the run is done.
//
// Git reaches GitHub with the user's token through a credential helper that reads it from the
// environment (TOKEN_ENV), so the token is never written to disk or put on a command line.

/** The environment variable the credential helper reads the GitHub token from. */
export const TOKEN_ENV = "ONION_REVIEW_GITHUB_TOKEN";

const HELPER = `!f() { test "$1" = get || exit 0; echo username=x-access-token; echo "password=$${TOKEN_ENV}"; }; f`;

/** What a run needs to check out a PR. */
export interface PrHead extends PrRef {
  headSha: string;
  baseRef: string;
}

export interface Checkout {
  /** The worktree, at the PR's head commit. */
  root: string;
  /** Removes the worktree. */
  dispose(): Promise<void>;
}

export class RepoCache {
  readonly dir: string;
  readonly #url: (owner: string, repo: string) => string;
  /** Work on one repository's clone happens one step at a time. */
  readonly #locks = new Map<string, Promise<unknown>>();

  constructor(dir: string, url = (owner: string, repo: string) => `https://github.com/${owner}/${repo}.git`) {
    this.dir = dir;
    this.#url = url;
  }

  repoDir(pr: PrRef): string {
    return join(this.dir, "repos", pr.owner, `${pr.repo}.git`);
  }

  async #exclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = (this.#locks.get(key) ?? Promise.resolve()).then(work, work);
    this.#locks.set(key, run);
    try {
      return await run;
    } finally {
      if (this.#locks.get(key) === run) this.#locks.delete(key);
    }
  }

  /** A worktree at the PR's head commit; `progress` hears about the slow steps. */
  async checkout(pr: PrHead, progress: (message: string) => void = () => {}): Promise<Checkout> {
    const repoDir = this.repoDir(pr);
    const root = join(this.dir, "worktrees", `${pr.owner}-${pr.repo}-${pr.number}-${randomUUID().slice(0, 8)}`);
    await this.#exclusive(repoDir, async () => {
      if (!existsSync(join(repoDir, "HEAD"))) {
        progress(`Cloning ${pr.owner}/${pr.repo} (once; later runs only fetch)…`);
        await mkdir(dirname(repoDir), { recursive: true });
        await new Git(dirname(repoDir)).run([
          "-c",
          "credential.helper=",
          "-c",
          `credential.helper=${HELPER}`,
          "clone",
          "--bare",
          "--filter=blob:none",
          "--no-tags",
          this.#url(pr.owner, pr.repo),
          repoDir,
        ]);
        const repo = new Git(repoDir);
        // Only this helper for the clone's own requests (later fetches, file contents on demand).
        await repo.run(["config", "--replace-all", "credential.helper", ""]);
        await repo.run(["config", "--add", "credential.helper", HELPER]);
      }
      const repo = new Git(repoDir);
      await repo.run(["check-ref-format", "--branch", pr.baseRef]);
      progress(`Fetching #${pr.number} and ${pr.baseRef}…`);
      await repo.run([
        "fetch",
        "--filter=blob:none",
        "--no-tags",
        "origin",
        `+refs/pull/${pr.number}/head:refs/onion-review/pull/${pr.number}`,
        `+refs/heads/${pr.baseRef}:refs/onion-review/base/${pr.baseRef}`,
      ]);
      if (!(await repo.hasCommit(pr.headSha))) {
        throw new Error(`The PR's head ${pr.headSha.slice(0, 7)} isn't on GitHub's PR branch anymore; try again.`);
      }
      await repo.run(["worktree", "prune"]);
      progress(`Checking out ${pr.headSha.slice(0, 7)}…`);
      await mkdir(dirname(root), { recursive: true });
      await repo.run(["worktree", "add", "--detach", root, pr.headSha]);
    });
    return {
      root,
      dispose: () =>
        this.#exclusive(repoDir, async () => {
          await new Git(repoDir).run(["worktree", "remove", "--force", root]).catch(async () => {
            await rm(root, { recursive: true, force: true });
            await new Git(repoDir).run(["worktree", "prune"]);
          });
        }),
    };
  }
}
