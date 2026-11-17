import { parseAnswers } from "@revonion/schema";
import type { ReviewAnswers, ReviewBundle } from "@revonion/schema";

/**
 * Where a host keeps the reviewer's answers. The UI loads them when it opens, again whenever it
 * becomes visible (another front end may have saved meanwhile), and saves after every change; hosts
 * that talk to a server should debounce in `save`.
 *
 * Several front ends can work on the same answers. A store takes a save only on top of the
 * revision it has (`answers.revision`): it resolves with the answers as stored, at their new
 * revision, or rejects with `AnswersChanged` and the answers it has, which the UI merges with its
 * own and saves again. A store that doesn't keep revisions may resolve with nothing.
 */
export interface AnswerStore {
  load(): Promise<ReviewAnswers | null>;
  save(answers: ReviewAnswers): Promise<ReviewAnswers | void>;
}

/** A save the store refused: someone else saved since the revision it was based on. */
export class AnswersChanged extends Error {
  /** The answers as stored now (null when there are none). */
  readonly current: ReviewAnswers | null;

  constructor(current: ReviewAnswers | null) {
    super(`The answers changed meanwhile (now at revision ${current?.revision ?? 0}).`);
    this.name = "AnswersChanged";
    this.current = current;
  }
}

/** The store's rule for a save: only on top of what's stored; the answers as stored next. */
export function nextRevision(stored: ReviewAnswers | null, answers: ReviewAnswers): ReviewAnswers {
  if (answers.revision !== (stored?.revision ?? 0)) throw new AnswersChanged(stored);
  return { ...answers, revision: answers.revision + 1 };
}

export function memoryAnswerStore(initial: ReviewAnswers | null = null): AnswerStore {
  let current = initial;
  return {
    load: async () => current,
    save: async (answers) => {
      current = nextRevision(current, answers);
      return current;
    },
  };
}

/** A storage key unique per PR and round. */
export function answersStorageKey(bundle: ReviewBundle): string {
  const { owner, repo, number } = bundle.pr;
  return `revonion:${owner}/${repo}#${number}:round-${bundle.round.number}`;
}

/**
 * Keeps answers in the browser, shared by its tabs. Storage can be unavailable (private mode,
 * blocked site data); then answers live only as long as the page.
 */
export function localStorageAnswerStore(key: string): AnswerStore {
  const fallback = memoryAnswerStore();
  const read = (): ReviewAnswers | null => {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return null;
    const parsed = parseAnswers(JSON.parse(raw));
    if (parsed.ok) return parsed.value;
    // Answers this version can't read are kept aside, not overwritten by the next save.
    globalThis.localStorage?.setItem(`${key}:unreadable`, raw);
    return null;
  };
  return {
    load: async () => {
      try {
        return read();
      } catch {
        return fallback.load();
      }
    },
    save: async (answers) => {
      let stored: ReviewAnswers;
      try {
        // Another tab may have saved meanwhile: read and write in one go (storage calls don't yield).
        stored = nextRevision(read(), answers);
        globalThis.localStorage?.setItem(key, JSON.stringify(stored));
      } catch (error) {
        if (error instanceof AnswersChanged) throw error;
        return fallback.save(answers);
      }
      return stored;
    },
  };
}
