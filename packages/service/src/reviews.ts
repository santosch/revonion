import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { StateDir } from "@revonion/engine";
import { parseAnswers, type PrRef, type ReviewAnswers, type ReviewBundle, type ReviewSummary } from "@revonion/schema";

// The reviews kept on this machine: every round's bundle (as the engine saves them) and the
// reviewer's answers next to it, one file per round.

export class Reviews {
  readonly state: StateDir;
  /** Saves in progress per file: one at a time, in order. */
  readonly #saving = new Map<string, Promise<unknown>>();

  constructor(dir: string) {
    this.state = new StateDir(dir);
  }

  /** Every PR's newest round, most recently generated first. */
  async list(): Promise<ReviewSummary[]> {
    const bundles = await this.state.latestOfEach();
    const summaries = await Promise.all(
      bundles.map(async (bundle) => {
        // Read only: listing never moves anything aside.
        const read = await this.#read(bundle.pr, bundle.round.number).catch(() => null);
        const answers = read === UNREADABLE ? null : read;
        const asked = new Set(bundle.questions.map((q) => q.id));
        return summarize(bundle, answers?.answers.filter((a) => asked.has(a.questionId)).length ?? 0);
      })
    );
    return summaries.toSorted((a, b) => b.generatedAt.localeCompare(a.generatedAt));
  }

  /** Removes everything kept of a PR's review: every round and its answers. */
  async remove(pr: PrRef): Promise<void> {
    await rm(this.state.prDir(pr), { recursive: true, force: true });
  }

  /** A PR's newest round, or a given one. */
  bundle(pr: PrRef, round?: number): Promise<ReviewBundle | null> {
    return round === undefined ? this.state.latest(pr) : this.state.round(pr, round);
  }

  answersPath(pr: PrRef, round: number): string {
    return this.state.answersPath(pr, round);
  }

  /** The answers given in a round; null if there are none yet. Answers that can't be read are kept aside. */
  async loadAnswers(pr: PrRef, round: number): Promise<ReviewAnswers | null> {
    const read = await this.#read(pr, round);
    if (read === null || read !== UNREADABLE) return read;
    // Kept under a name of its own (never overwritten), so the next save can't lose it.
    const path = this.answersPath(pr, round);
    const aside = `${path}.unreadable-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    await copyFile(path, aside, constants.COPYFILE_EXCL).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    return null;
  }

  /** A round's answers as stored: null if there are none, UNREADABLE if they can't be read. */
  async #read(pr: PrRef, round: number): Promise<ReviewAnswers | typeof UNREADABLE | null> {
    let raw: string;
    try {
      raw = await readFile(this.answersPath(pr, round), "utf8");
    } catch (error) {
      // Only a missing file means "no answers yet"; anything else must not lead to overwriting them.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    try {
      const parsed = parseAnswers(JSON.parse(raw));
      return parsed.ok ? parsed.value : UNREADABLE;
    } catch {
      return UNREADABLE;
    }
  }

  /**
   * Saves a round's answers; they must belong to that PR and round, and be based on the revision
   * stored (else AnswersConflict, with the answers stored). Resolves with the answers as stored,
   * at their new revision.
   */
  async saveAnswers(pr: PrRef, round: number, data: unknown): Promise<ReviewAnswers> {
    const parsed = parseAnswers(data);
    if (!parsed.ok) throw new InvalidAnswers(parsed.error);
    const answers = parsed.value;
    const same = answers.pr.owner === pr.owner && answers.pr.repo === pr.repo && answers.pr.number === pr.number;
    if (!same || answers.round !== round) throw new InvalidAnswers("The answers belong to another PR or round.");
    const path = this.answersPath(pr, round);
    const write = async () => {
      // Read and written in the same turn of the queue, so no other save comes in between.
      const stored = await this.#read(pr, round);
      const current = stored === UNREADABLE ? null : stored;
      if (answers.revision !== (current?.revision ?? 0)) throw new AnswersConflict(current);
      const next = { ...answers, revision: answers.revision + 1 };
      await mkdir(this.state.prDir(pr), { recursive: true });
      // Written next to the file under a name of its own, then moved over it: a crash or another
      // save never leaves half a file.
      const temp = `${path}.${process.pid}-${randomUUID()}.tmp`;
      await writeFile(temp, `${JSON.stringify(next, null, 2)}\n`);
      await rename(temp, path);
      return next;
    };
    const queued = (this.#saving.get(path) ?? Promise.resolve()).then(write, write);
    this.#saving.set(path, queued);
    try {
      return await queued;
    } finally {
      if (this.#saving.get(path) === queued) this.#saving.delete(path);
    }
  }
}

const UNREADABLE = Symbol("unreadable");

/** Answers that don't fit the schema or this review. */
export class InvalidAnswers extends Error {}

/** A save based on another revision than the one stored: someone else saved in between. */
export class AnswersConflict extends Error {
  /** The answers as stored (null if there are none any more). */
  readonly current: ReviewAnswers | null;

  constructor(current: ReviewAnswers | null) {
    super(`The answers changed meanwhile (now at revision ${current?.revision ?? 0}).`);
    this.current = current;
  }
}

function summarize(bundle: ReviewBundle, answered: number): ReviewSummary {
  const { pr } = bundle;
  return {
    pr: {
      owner: pr.owner,
      repo: pr.repo,
      number: pr.number,
      title: pr.title,
      url: pr.url,
      author: pr.author,
      isDraft: pr.isDraft,
    },
    round: bundle.round.number,
    headSha: pr.headSha,
    generatedAt: bundle.generatedAt,
    ...(bundle.generator.model ? { model: bundle.generator.model } : {}),
    groups: bundle.groups.length,
    questions: bundle.questions.length,
    answered,
  };
}
