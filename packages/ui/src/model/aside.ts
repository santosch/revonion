import { isFormattingOnly, isTranslationPath, type FileChange, type Hunk } from "@revonion/schema";

// Files there is little to read in: on a group's code page they start folded, with their counts.

/** What a file is when all of its changes here are something to read only if you want to. */
const ASIDE: Partial<Record<Hunk["role"], string>> = {
  test: "tests",
  translation: "translations",
  generated: "generated",
  lockfile: "lockfile",
};

/** Why a file can wait folded: tests, translations, formatting only…; null for code to read. */
export function asideOf(file: FileChange, hunks: Hunk[]): string | null {
  // Reviews made before translations had a role know them by their path.
  if (isTranslationPath(file.path) && !hunks.some((h) => h.role === "test")) return "translations";
  if (hunks.length > 0 && hunks.every((h) => isFormattingOnly(h, file.path))) return "formatting only";
  const labels = new Set(hunks.map((h) => ASIDE[h.role] ?? null));
  return labels.size === 1 ? ([...labels][0] ?? null) : null;
}
