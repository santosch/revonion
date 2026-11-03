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

export type DiffMode = "split" | "unified";

const DIFF_MODE_KEY = "onion-review:diff-mode";

/** Side by side unless the viewer chose otherwise. */
export function loadDiffMode(): DiffMode {
  return readPreference(DIFF_MODE_KEY) === "unified" ? "unified" : "split";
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
