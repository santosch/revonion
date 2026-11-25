import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export class GitError extends Error {
  readonly args: string[];
  /** Git's exit code, when it ran and ended with one. */
  readonly exitCode: number | undefined;

  constructor(message: string, args: string[], exitCode?: number) {
    super(message);
    this.args = args;
    this.exitCode = exitCode;
  }
}

/** A git repository on disk. All commands run without a shell. */
export class Git {
  readonly cwd: string;
  /** Stops the commands that are running, and refuses new ones. */
  readonly #signal: AbortSignal | undefined;

  constructor(cwd: string, signal?: AbortSignal) {
    this.cwd = cwd;
    this.#signal = signal;
  }

  async run(args: string[]): Promise<string> {
    this.#signal?.throwIfAborted();
    try {
      // Large diffs exceed the default buffer; 512 MB is far beyond any reviewable PR.
      const { stdout } = await run("git", ["-c", "core.quotePath=false", ...args], {
        cwd: this.cwd,
        maxBuffer: 512 * 1024 * 1024,
        encoding: "utf8",
        ...(this.#signal ? { signal: this.#signal } : {}),
      });
      return stdout;
    } catch (error) {
      this.#signal?.throwIfAborted();
      const { stderr, code } = error as { stderr?: string; code?: unknown };
      const said = stderr?.trim();
      throw new GitError(
        `git ${args.join(" ")} failed${said ? `: ${said}` : ""}`,
        args,
        typeof code === "number" ? code : undefined
      );
    }
  }

  async root(): Promise<string> {
    return (await this.run(["rev-parse", "--show-toplevel"])).trim();
  }

  async head(): Promise<string> {
    return (await this.run(["rev-parse", "HEAD"])).trim();
  }

  async currentBranch(): Promise<string | null> {
    const name = (await this.run(["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    return name === "HEAD" ? null : name;
  }

  async remoteUrl(remote = "origin"): Promise<string> {
    return (await this.run(["remote", "get-url", remote])).trim();
  }

  async hasCommit(sha: string): Promise<boolean> {
    try {
      await this.run(["cat-file", "-e", `${sha}^{commit}`]);
      return true;
    } catch {
      return false;
    }
  }

  async mergeBase(a: string, b: string): Promise<string> {
    return (await this.run(["merge-base", a, b])).trim();
  }

  /** Uncommitted changes to tracked files (untracked files don't matter for a review). */
  async dirtyFiles(): Promise<string[]> {
    const out = await this.run(["status", "--porcelain=v1", "-z", "--untracked-files=no"]);
    return out
      .split("\0")
      .filter(Boolean)
      .map((entry) => entry.slice(3));
  }

  /** The patch of one file between two commits (rename detection off: the path is followed as it is). */
  async diffFile(from: string, to: string, path: string): Promise<string> {
    return this.run(["diff", "--no-color", "--no-ext-diff", "--no-renames", "-U3", from, to, "--", path]);
  }

  /** A file's content at a commit, or null if it doesn't exist there. */
  async show(ref: string, path: string): Promise<string | null> {
    try {
      return await this.run(["show", `${ref}:${path}`]);
    } catch {
      return null;
    }
  }
}
