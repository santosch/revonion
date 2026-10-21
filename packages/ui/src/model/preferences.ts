// Per-viewer UI preferences, kept in the browser. Storage can be unavailable (private mode,
// blocked site data); then a preference lasts as long as the page.

const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string) {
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
  return read(DIFF_MODE_KEY) === "unified" ? "unified" : "split";
}

export function saveDiffMode(mode: DiffMode) {
  write(DIFF_MODE_KEY, mode);
}

/** Where a viewer was in a review, so a reload continues there. */
export interface SavedPosition {
  step: string;
  card: number;
}

export function loadPosition(reviewKey: string): SavedPosition | null {
  try {
    const value = JSON.parse(read(`${reviewKey}:position`) ?? "null") as unknown;
    if (value && typeof value === "object" && "step" in value && "card" in value) {
      const { step, card } = value as Record<string, unknown>;
      if (typeof step === "string" && typeof card === "number") return { step, card };
    }
  } catch {
    // An unreadable position just starts the review at the beginning.
  }
  return null;
}

export function savePosition(reviewKey: string, position: SavedPosition) {
  write(`${reviewKey}:position`, JSON.stringify(position));
}
