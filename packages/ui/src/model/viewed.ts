import type { Group, ReviewAnswers } from "@revonion/schema";
import { groupVisit } from "./answers";
import { groupFiles, type ReviewModel } from "./review-model";

// Viewed files on GitHub and groups here describe the same progress in two shapes: GitHub ticks
// files, revonion marks groups. GitHub is the source of truth for files: a file gets ticked
// there once every group with changes in it is done here, and revonion never unticks anything.
// A group counts as seen when it was marked here, or when all its files are viewed on GitHub.

/** How the host reads and writes viewed files on GitHub, for the commit the review covered. */
export interface ViewedSync {
  /** The PR's files that are viewed on GitHub (and haven't changed since), by path. */
  load(): Promise<string[]>;
  /**
   * Marks files viewed on GitHub; resolves with the files GitHub refused and those left alone
   * because they changed after the reviewed commit.
   */
  mark(paths: string[]): Promise<{ failed: string[]; changed: string[] }>;
}

/** Every file a group touches. */
export const filesOf = (model: ReviewModel, group: Group): string[] =>
  groupFiles(model, group).map(({ file }) => file.path);

/** Files to tick on GitHub: every group with changes in them is done here, and they aren't viewed there yet. */
export function toMarkViewed(
  model: ReviewModel,
  answers: ReviewAnswers,
  viewedOnGitHub: ReadonlySet<string>
): string[] {
  const done = new Set<string>();
  const open = new Set<string>();
  for (const group of model.groups) {
    const target = groupVisit(answers, group.id) ? done : open;
    for (const path of filesOf(model, group)) target.add(path);
  }
  return [...done].filter((path) => !open.has(path) && !viewedOnGitHub.has(path));
}

export type SeenState = "reviewed" | "skimmed" | "viewed-on-github";

/** Whether a group counts as seen, and how: marked here, or all its files viewed on GitHub. */
export function seenState(
  model: ReviewModel,
  answers: ReviewAnswers,
  viewedOnGitHub: ReadonlySet<string>,
  group: Group
): SeenState | undefined {
  const visit = groupVisit(answers, group.id);
  if (visit) return visit;
  const files = filesOf(model, group);
  return files.length > 0 && files.every((path) => viewedOnGitHub.has(path)) ? "viewed-on-github" : undefined;
}
