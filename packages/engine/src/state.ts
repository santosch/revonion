import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseBundle, type PrRef, type ReviewBundle } from "@onion-review/schema";

// Bundles are kept per PR and round in a state directory (default: .onion-review/ in the repo).
// Later rounds build on the previous one: cached analysis, answers carried forward.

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
  async latest(pr: PrRef): Promise<ReviewBundle | null> {
    let names: string[];
    try {
      names = await readdir(this.prDir(pr));
    } catch {
      return null;
    }
    const rounds = names
      .map((name) => Number(/^round-(\d+)\.json$/.exec(name)?.[1]))
      .filter((n) => Number.isInteger(n))
      .sort((a, b) => b - a);
    for (const round of rounds) {
      try {
        const parsed = parseBundle(JSON.parse(await readFile(this.roundPath(pr, round), "utf8")));
        if (parsed.ok) return parsed.value;
      } catch {
        // An unreadable round is skipped; the one before it still counts.
      }
    }
    return null;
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
