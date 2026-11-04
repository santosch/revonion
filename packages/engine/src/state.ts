import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseAnswers, parseBundle, type PrRef, type ReviewAnswers, type ReviewBundle } from "@revonion/schema";

// Bundles are kept per PR and round in a state directory: one bundle per PR and round. By default
// that's revonion's own storage, outside any repository, shared by the CLI and the app.

/**
 * Where revonion keeps its data: REVONION_HOME, else the platform's place for app data
 * (XDG_DATA_HOME or ~/.local/share on Linux, Application Support on macOS, APPDATA on Windows).
 */
export function revonionHome(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (env.REVONION_HOME) return env.REVONION_HOME;
  if (platform === "darwin") return join(homedir(), "Library", "Application Support", "revonion");
  if (platform === "win32") return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "revonion");
  return join(env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "revonion");
}

/** Where reviews are kept by default: the rounds of every PR. */
export const defaultStateDir = (env: NodeJS.ProcessEnv = process.env) => join(revonionHome(env), "reviews");

/** Names as GitHub allows them, so a PR's folder can't reach outside the state directory. */
const OWNER = /^[A-Za-z0-9][A-Za-z0-9-]*$/;
const REPO = /^[A-Za-z0-9._-]+$/;

export function isPrRef(pr: PrRef): boolean {
  return (
    OWNER.test(pr.owner) &&
    REPO.test(pr.repo) &&
    pr.repo !== "." &&
    pr.repo !== ".." &&
    Number.isInteger(pr.number) &&
    pr.number > 0
  );
}

/** A PR reference that can't be a GitHub PR. */
export class InvalidPrRef extends Error {
  constructor(pr: PrRef) {
    super(`Not a GitHub PR: ${pr.owner}/${pr.repo}#${pr.number}`);
  }
}

/**
 * Where a repository's own `.onion-review/` folder kept a PR's rounds (`owner-repo-number`), for
 * taking them over into revonion's storage.
 */
export function legacyPrDir(root: string, pr: PrRef): string {
  const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_");
  return join(root, ".onion-review", `${safe(pr.owner)}-${safe(pr.repo)}-${pr.number}`);
}

export class StateDir {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  /** A PR's folder: owner/repo/number, so no two PRs can share one. */
  prDir(pr: PrRef): string {
    if (!isPrRef(pr)) throw new InvalidPrRef(pr);
    return join(this.dir, pr.owner, pr.repo, String(pr.number));
  }

  /** The newest valid round saved for a PR. */
  async latest(pr: PrRef): Promise<ReviewBundle | null> {
    const bundle = await this.#newestIn(this.prDir(pr));
    return bundle && samePr(bundle.pr, pr) ? bundle : null;
  }

  /** The newest valid round of every PR kept here. */
  async latestOfEach(): Promise<ReviewBundle[]> {
    const dirs = async (path: string) =>
      readdir(path, { withFileTypes: true }).then(
        (entries) => entries.filter((e) => e.isDirectory()).map((e) => join(path, e.name)),
        () => [] as string[]
      );
    const prDirs: string[] = [];
    for (const owner of await dirs(this.dir)) {
      for (const repo of await dirs(owner)) prDirs.push(...(await dirs(repo)));
    }
    const found = await Promise.all(prDirs.map((dir) => this.#newestIn(dir)));
    return found.filter((b): b is ReviewBundle => b !== null);
  }

  async #newestIn(dir: string): Promise<ReviewBundle | null> {
    const names = await readdir(dir).catch(() => [] as string[]);
    const rounds = names
      .map((name) => Number(/^round-(\d+)\.json$/.exec(name)?.[1]))
      .filter((n) => Number.isInteger(n))
      .toSorted((a, b) => b - a);
    for (const round of rounds) {
      try {
        const parsed = parseBundle(JSON.parse(await readFile(join(dir, `round-${round}.json`), "utf8")));
        if (parsed.ok) return parsed.value;
      } catch {
        // An unreadable round is skipped; the one before it still counts.
      }
    }
    return null;
  }

  /** One round of a PR, or null if it isn't kept or can't be read. */
  async round(pr: PrRef, round: number): Promise<ReviewBundle | null> {
    try {
      const parsed = parseBundle(JSON.parse(await readFile(this.roundPath(pr, round), "utf8")));
      return parsed.ok && samePr(parsed.value.pr, pr) ? parsed.value : null;
    } catch {
      return null;
    }
  }

  /** Copies a PR's rounds from another folder (e.g. a repository's old `.onion-review/`); how many. */
  async adopt(pr: PrRef, from: string): Promise<number> {
    const names = await readdir(from).catch(() => [] as string[]);
    let adopted = 0;
    for (const name of names.filter((n) => /^round-\d+\.json$/.test(n))) {
      try {
        const parsed = parseBundle(JSON.parse(await readFile(join(from, name), "utf8")));
        if (!parsed.ok || !samePr(parsed.value.pr, pr)) continue;
        await this.save(parsed.value);
        adopted++;
      } catch {
        // An unreadable round stays where it is.
      }
    }
    return adopted;
  }

  /** Where the reviewer's answers to a round are kept, next to its bundle. */
  answersPath(pr: PrRef, round: number): string {
    return join(this.prDir(pr), `round-${round}.answers.json`);
  }

  /** The answers given in a round, if there are any that can be read. */
  async answers(pr: PrRef, round: number): Promise<ReviewAnswers | null> {
    try {
      const parsed = parseAnswers(JSON.parse(await readFile(this.answersPath(pr, round), "utf8")));
      return parsed.ok && samePr(parsed.value.pr, pr) && parsed.value.round === round ? parsed.value : null;
    } catch {
      return null;
    }
  }

  roundPath(pr: PrRef, round: number): string {
    return join(this.prDir(pr), `round-${round}.json`);
  }

  async save(bundle: ReviewBundle): Promise<string> {
    await mkdir(this.prDir(bundle.pr), { recursive: true });
    // Keeps the state out of git without touching the repository's .gitignore.
    await writeFile(join(this.dir, ".gitignore"), "*\n");
    const path = this.roundPath(bundle.pr, bundle.round.number);
    await writeFile(path, `${JSON.stringify(bundle, null, 2)}\n`);
    return path;
  }
}

const samePr = (a: PrRef, b: PrRef) => a.owner === b.owner && a.repo === b.repo && a.number === b.number;

/**
 * The round for a new bundle: the same commit regenerates its round, a new commit starts the next
 * one.
 */
export function nextRound(previous: ReviewBundle | null, headSha: string): ReviewBundle["round"] {
  if (!previous) return { number: 1 };
  if (previous.pr.headSha === headSha) return previous.round;
  return {
    number: previous.round.number + 1,
    previous: { number: previous.round.number, headSha: previous.pr.headSha },
  };
}
