import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { link, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { uptime } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Git, TOKEN_ENV } from "@revonion/engine";
import type { PrRef } from "@revonion/schema";

// Checkouts for the analysis, without touching the user's own working copies: one slim clone per
// repository (commits and trees; file contents come when needed), and for every run a temporary
// worktree at exactly the PR's head commit, removed when the run is done.
//
// Several processes can use one cache at a time (the server, the CLI, an evaluation): work on a
// clone takes its lock file, and each worktree's name carries the process it belongs to.
//
// Git reaches GitHub with the user's token through a credential helper that reads it from the
// environment (TOKEN_ENV), so the token is never written to disk or put on a command line.

export { TOKEN_ENV };

/** Answers only for https://github.com: a PR can't point git (or git-lfs) elsewhere to get it. */
export const CREDENTIAL_HELPER = [
  "!f() {",
  'test "$1" = get || exit 0; p=; h=;',
  'while read -r l; do case "$l" in protocol=https) p=1;; host=github.com) h=1;; esac; done;',
  'test "$p$h" = 11 || exit 0;',
  `echo username=x-access-token; echo "password=$${TOKEN_ENV}";`,
  "}; f",
].join(" ");

/** Checkouts don't run git-lfs: it would fetch from wherever the PR's .lfsconfig points. */
const NO_LFS = ["-c", "filter.lfs.smudge=", "-c", "filter.lfs.process=", "-c", "filter.lfs.required=false"];

/** A branch name as part of one ref name: `release` and `release/1.0` can't both be folders' names. */
const refPart = (branch: string) => encodeURIComponent(branch);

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

/** Whether a process with this id runs (on this machine). */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // It runs, as another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * When this machine started, in minutes. Process ids start over with every start, so a process id
 * written before it belongs to another process now, if to any.
 */
const BOOT = Math.round((Date.now() - uptime() * 1000) / 60_000);
/** The boot time drifts with the clock a little. */
const sameBoot = (boot: number) => Math.abs(boot - BOOT) <= 2;

/** The locks this process holds now, by their token. */
const held = new Set<string>();

/** Whether a lock file's holder (`pid boot token`, as written below) still works on the clone. */
function holds(content: string): boolean {
  const [pid, boot, token] = content.trim().split(" ");
  // Empty for a moment while its holder writes it: then it's held.
  if (!pid) return true;
  if (!sameBoot(Number(boot))) return false;
  // This process's own: held while it's in the set (another cache in this process holds it).
  if (Number(pid) === process.pid) return held.has(token ?? "");
  return running(Number(pid));
}

/** How long a waiting process sleeps before it looks at a lock again. */
const LOCK_POLL_MS = 200;
/** After this long waiting, the progress says what for. */
const LOCK_SAY_MS = 5000;

/**
 * Runs `work` while holding the lock file at `path`. Another process waits for it; a lock whose
 * holder is gone (it stopped while holding it) is taken over.
 */
async function withLockFile<T>(
  path: string,
  work: () => Promise<T>,
  waiting: () => void,
  signal?: AbortSignal
): Promise<T> {
  const token = randomUUID();
  const mine = `${process.pid} ${BOOT} ${token}`;
  const since = Date.now();
  let said = false;
  for (;;) {
    signal?.throwIfAborted();
    try {
      await writeFile(path, mine, { flag: "wx" });
      held.add(token);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const content = await readFile(path, "utf8").catch(() => null);
      if (content !== null && !holds(content)) {
        // Moved aside first: of several taking over at once, one gets it. What was moved aside is
        // put back if it wasn't the stale lock (someone took it over in between).
        const aside = `${path}.${token}`;
        if (
          await rename(path, aside).then(
            () => true,
            () => false
          )
        ) {
          const moved = await readFile(aside, "utf8").catch(() => "");
          if (moved !== content) await link(aside, path).catch(() => undefined);
          await rm(aside, { force: true });
        }
        continue;
      }
      if (!said && Date.now() - since > LOCK_SAY_MS) {
        said = true;
        waiting();
      }
      await delay(LOCK_POLL_MS, undefined, signal ? { signal } : undefined);
    }
  }
  try {
    return await work();
  } finally {
    held.delete(token);
    // Only while it's still this lock: one taken over (this process seemed gone) isn't ours anymore.
    if ((await readFile(path, "utf8").catch(() => "")) === mine) await rm(path, { force: true });
  }
}

/** The worktrees this process made and still uses, by name. */
const inUse = new Set<string>();

export class RepoCache {
  readonly dir: string;
  readonly #url: (owner: string, repo: string) => string;
  /** Work on one repository's clone happens one step at a time: in this process, then across processes. */
  readonly #locks = new Map<string, Promise<unknown>>();

  constructor(dir: string, url = (owner: string, repo: string) => `https://github.com/${owner}/${repo}.git`) {
    this.dir = dir;
    this.#url = url;
  }

  repoDir(pr: PrRef): string {
    return join(this.dir, "repos", pr.owner, `${pr.repo}.git`);
  }

  /**
   * Removes the worktrees left behind by processes that stopped during a run (their records in the
   * clones go with the next run's prune). Those of processes still running stay.
   */
  async clean(): Promise<void> {
    const dir = join(this.dir, "worktrees");
    const entries = await readdir(dir).catch(() => []);
    await Promise.all(
      entries.map(async (name) => {
        const [, pid, boot] = /-p(\d+)(?:-b(\d+))?-[0-9a-f]{8}$/.exec(name) ?? [];
        const used =
          pid !== undefined &&
          (boot === undefined || sameBoot(Number(boot))) &&
          (Number(pid) === process.pid ? inUse.has(name) : running(Number(pid)));
        if (!used) await rm(join(dir, name), { recursive: true, force: true });
      })
    );
  }

  /** Runs `work` on the clone at `repoDir` once nothing else, in this process or another, works on it. */
  async #exclusive<T>(
    repoDir: string,
    work: () => Promise<T>,
    signal?: AbortSignal,
    waiting: () => void = () => {}
  ): Promise<T> {
    const locked = async () => {
      await mkdir(dirname(repoDir), { recursive: true });
      return withLockFile(`${repoDir}.lock`, work, waiting, signal);
    };
    const run = (this.#locks.get(repoDir) ?? Promise.resolve()).then(locked, locked);
    this.#locks.set(repoDir, run);
    try {
      return await run;
    } finally {
      if (this.#locks.get(repoDir) === run) this.#locks.delete(repoDir);
    }
  }

  /** A worktree at the PR's head commit; `progress` hears about the slow steps. */
  async checkout(pr: PrHead, progress: (message: string) => void = () => {}, signal?: AbortSignal): Promise<Checkout> {
    const repoDir = this.repoDir(pr);
    // Named after the process (and when the machine started), so `clean` knows whether it's in use.
    const name = `${pr.owner}-${pr.repo}-${pr.number}-p${process.pid}-b${BOOT}-${randomUUID().slice(0, 8)}`;
    const root = join(this.dir, "worktrees", name);
    inUse.add(name);
    const waiting = () => progress(`Waiting for another Revonion process working on ${pr.owner}/${pr.repo}…`);
    await this.#exclusive(
      repoDir,
      async () => {
        if (!existsSync(join(repoDir, "HEAD"))) {
          progress(`Cloning ${pr.owner}/${pr.repo} (once; later runs only fetch)…`);
          // Made aside and moved in when complete, so a clone that was cut short isn't taken for one.
          const partial = `${repoDir}.partial`;
          await rm(partial, { recursive: true, force: true });
          await new Git(dirname(repoDir), signal).run([
            "-c",
            "credential.helper=",
            "-c",
            `credential.helper=${CREDENTIAL_HELPER}`,
            "clone",
            "--bare",
            "--filter=blob:none",
            "--no-tags",
            this.#url(pr.owner, pr.repo),
            partial,
          ]);
          await rename(partial, repoDir);
        }
        const repo = new Git(repoDir, signal);
        // Only this helper for the clone's own requests (fetches, file contents on demand). A clone
        // made by an earlier version gets the current one; one that has it is left alone, so other
        // runs using the clone right now never see it without a helper.
        const helpers = await repo.run(["config", "--local", "--get-all", "credential.helper"]).catch(() => "");
        if (helpers !== `\n${CREDENTIAL_HELPER}\n`) {
          await repo.run(["config", "--replace-all", "credential.helper", ""]);
          await repo.run(["config", "--add", "credential.helper", CREDENTIAL_HELPER]);
        }
        await repo.run(["check-ref-format", "--branch", pr.baseRef]);
        progress(`Fetching #${pr.number} and ${pr.baseRef}…`);
        await repo.run([
          "fetch",
          "--filter=blob:none",
          "--no-tags",
          "origin",
          `+refs/pull/${pr.number}/head:refs/revonion/pull/${pr.number}`,
          `+refs/heads/${pr.baseRef}:refs/revonion/base/${refPart(pr.baseRef)}`,
        ]);
        if (!(await repo.hasCommit(pr.headSha))) {
          throw new Error(`The PR's head ${pr.headSha.slice(0, 7)} isn't on GitHub's PR branch anymore; try again.`);
        }
        await repo.run(["worktree", "prune"]);
        progress(`Checking out ${pr.headSha.slice(0, 7)}…`);
        await mkdir(dirname(root), { recursive: true });
        await repo.run([...NO_LFS, "worktree", "add", "--detach", root, pr.headSha]).catch(async (error: unknown) => {
          // Stopped or failed halfway: no half-made checkout stays behind.
          await rm(root, { recursive: true, force: true });
          await new Git(repoDir).run(["worktree", "prune"]).catch(() => undefined);
          throw error;
        });
      },
      signal,
      waiting
    ).catch((error: unknown) => {
      inUse.delete(name);
      throw error;
    });
    return {
      root,
      dispose: () =>
        this.#exclusive(repoDir, async () => {
          await new Git(repoDir).run(["worktree", "remove", "--force", root]).catch(async () => {
            await rm(root, { recursive: true, force: true });
            await new Git(repoDir).run(["worktree", "prune"]);
          });
          inUse.delete(name);
        }),
    };
  }
}
