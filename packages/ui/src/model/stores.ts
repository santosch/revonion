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
 * blocked site data, full); from the first time it fails, answers live only as long as the page.
 */
export function localStorageAnswerStore(key: string): AnswerStore {
  // Once storage failed, only the page's memory, starting from what storage had: switching back
  // and forth would mix two revisions of the answers.
  let fallback: AnswerStore | null = null;
  const giveUp = (last: ReviewAnswers | null) => (fallback ??= memoryAnswerStore(last));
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
      if (fallback) return fallback.load();
      try {
        return read();
      } catch {
        return giveUp(null).load();
      }
    },
    save: async (answers) => {
      if (fallback) return fallback.save(answers);
      // Another tab may have saved meanwhile: read and write in one go (storage calls don't yield).
      let current: ReviewAnswers | null;
      try {
        current = read();
      } catch {
        return giveUp(null).save(answers);
      }
      const stored = nextRevision(current, answers);
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(stored));
      } catch {
        return giveUp(current).save(answers);
      }
      return stored;
    },
  };
}

/**
 * Answers that couldn't be saved, kept in the browser until they are: the answers, and the stored
 * ones they build on (to merge with what was saved meanwhile). Opening the review again takes them
 * over, so a closed window or a reload loses nothing.
 */
export interface UnsavedAnswers {
  base: ReviewAnswers | null;
  answers: ReviewAnswers;
}

const unsavedKey = (bundle: ReviewBundle) => `${answersStorageKey(bundle)}:unsaved`;

export function readUnsaved(bundle: ReviewBundle): UnsavedAnswers | null {
  try {
    const raw = globalThis.localStorage?.getItem(unsavedKey(bundle));
    if (!raw) return null;
    const kept = JSON.parse(raw) as { base: unknown; answers: unknown };
    const answers = parseAnswers(kept.answers);
    const base = kept.base === null ? null : parseAnswers(kept.base);
    if (!answers.ok || (base !== null && !base.ok)) return null;
    return { base: base?.ok ? base.value : null, answers: answers.value };
  } catch {
    return null;
  }
}

/** Keeps answers that couldn't be saved; false when the browser can't keep them either. */
export function keepUnsaved(bundle: ReviewBundle, unsaved: UnsavedAnswers): boolean {
  try {
    globalThis.localStorage?.setItem(unsavedKey(bundle), JSON.stringify(unsaved));
    return globalThis.localStorage !== undefined;
  } catch {
    return false;
  }
}

/** The answers kept are saved now. */
export function dropUnsaved(bundle: ReviewBundle): void {
  try {
    globalThis.localStorage?.removeItem(unsavedKey(bundle));
  } catch {
    // Nothing kept, or nothing to keep it in.
  }
}
