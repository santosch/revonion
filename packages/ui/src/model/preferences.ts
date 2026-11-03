// Per-viewer UI preferences, kept in the browser. Storage can be unavailable (private mode,
// blocked site data); then a preference lasts as long as the page.

const memory = new Map<string, string>();

/** A remembered preference (null when there's none). */
export function readPreference(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

export function writePreference(key: string, value: string) {
  memory.set(key, value);
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // The in-memory copy above is the fallback.
  }
}

/** A remembered choice among `options`; the fallback when there's none (or an unknown one). */
export function readChoice<T extends string>(key: string, options: readonly T[], fallback: T): T {
  const stored = readPreference(key);
  return options.find((option) => option === stored) ?? fallback;
}

export type DiffMode = "split" | "unified";

const DIFF_MODE_KEY = "onion-review:diff-mode";

/** Side by side unless the viewer chose otherwise. */
export function loadDiffMode(): DiffMode {
  return readChoice<DiffMode>(DIFF_MODE_KEY, ["split", "unified"], "split");
}

export function saveDiffMode(mode: DiffMode) {
  writePreference(DIFF_MODE_KEY, mode);
}

/** Where a viewer was in a review (a step key), so a reload continues there. */
export function loadPosition(reviewKey: string): string | null {
  return readPreference(`${reviewKey}:position`);
}

export function savePosition(reviewKey: string, stepKey: string) {
  writePreference(`${reviewKey}:position`, stepKey);
}
