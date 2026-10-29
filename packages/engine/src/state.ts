import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseBundle, type PrRef, type ReviewBundle } from "@onion-review/schema";

// Bundles are kept per PR and round in a state directory: one bundle per PR and round. By default
// that's onion-review's own storage, outside any repository, shared by the CLI and the app.

/**
 * Where onion-review keeps its data: ONION_REVIEW_HOME, else the platform's place for app data
 * (XDG_DATA_HOME or ~/.local/share on Linux, Application Support on macOS, APPDATA on Windows).
 */
export function onionReviewHome(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (env.ONION_REVIEW_HOME) return env.ONION_REVIEW_HOME;
  if (platform === "darwin") return join(homedir(), "Library", "Application Support", "onion-review");
  if (platform === "win32") return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "onion-review");
  return join(env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "onion-review");
}

/** Where reviews are kept by default: the rounds of every PR. */
export const defaultStateDir = (env: NodeJS.ProcessEnv = process.env) => join(onionReviewHome(env), "reviews");

export class StateDir {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  prDir(pr: PrRef): string {
    const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_");
    return join(this.dir, `${safe(pr.owner)}-${safe(pr.repo)}-${pr.number}`);
  }

  /** The newest valid round saved for a PR. */
  latest(pr: PrRef): Promise<ReviewBundle | null> {
    return this.#newestIn(this.prDir(pr));
  }

  /** The newest valid round of every PR kept here. */
  async latestOfEach(): Promise<ReviewBundle[]> {
    let names: string[];
    try {
      names = await readdir(this.dir, { withFileTypes: true }).then((entries) =>
        entries.filter((e) => e.isDirectory()).map((e) => e.name)
      );
    } catch {
      return [];
    }
    const found = await Promise.all(names.map((name) => this.#newestIn(join(this.dir, name))));
    return found.filter((b): b is ReviewBundle => b !== null);
  }

  async #newestIn(dir: string): Promise<ReviewBundle | null> {
    const names = await readdir(dir).catch(() => [] as string[]);
    const rounds = names
      .map((name) => Number(/^round-(\d+)\.json$/.exec(name)?.[1]))
      .filter((n) => Number.isInteger(n))
      .sort((a, b) => b - a);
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
      return parsed.ok ? parsed.value : null;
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
