import { parseAnswers } from "@onion-review/schema";
import type { ReviewAnswers, ReviewBundle } from "@onion-review/schema";

/**
 * Where a host keeps the reviewer's answers. The UI loads once on mount and saves after every
 * change; hosts that talk to a server should debounce in `save`.
 */
export interface AnswerStore {
  load(): Promise<ReviewAnswers | null>;
  save(answers: ReviewAnswers): Promise<void>;
}

export function memoryAnswerStore(initial: ReviewAnswers | null = null): AnswerStore {
  let current = initial;
  return {
    load: async () => current,
    save: async (answers) => {
      current = answers;
    },
  };
}

/** A storage key unique per PR and round. */
export function answersStorageKey(bundle: ReviewBundle): string {
  const { owner, repo, number } = bundle.pr;
  return `onion-review:${owner}/${repo}#${number}:round-${bundle.round.number}`;
}

/**
 * Keeps answers in the browser. Storage can be unavailable (private mode, blocked site data);
 * then answers live only as long as the page.
 */
export function localStorageAnswerStore(key: string): AnswerStore {
  const fallback = memoryAnswerStore();
  return {
    load: async () => {
      try {
        const raw = globalThis.localStorage?.getItem(key);
        if (!raw) return null;
        const parsed = parseAnswers(JSON.parse(raw));
        if (parsed.ok) return parsed.value;
        // Answers this version can't read are kept aside, not overwritten by the next save.
        globalThis.localStorage?.setItem(`${key}:unreadable`, raw);
        return null;
      } catch {
        return fallback.load();
      }
    },
    save: async (answers) => {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(answers));
      } catch {
        await fallback.save(answers);
      }
    },
  };
}
