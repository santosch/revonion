import type { Group, ReviewAnswers } from "@onion-review/schema";
import { groupVisit } from "./answers";
import { groupFiles, type ReviewModel } from "./review-model";

// Viewed files on GitHub and groups here describe the same progress in two shapes: GitHub ticks
// files, onion-review marks groups. A file is viewed once every group with changes in it is done;
// a group counts as seen when it was marked here, or when all its files are viewed on GitHub.

/** How the host reads and writes viewed files on GitHub. */
export interface ViewedSync {
  /** The PR's files that are viewed on GitHub (and haven't changed since), by path. */
  load(): Promise<string[]>;
  /** Marks files viewed, or not viewed, on GitHub. */
  mark(paths: string[], viewed: boolean): Promise<void>;
}

/** Every file a group touches. */
export const filesOf = (model: ReviewModel, group: Group): string[] =>
  groupFiles(model, group).map(({ file }) => file.path);

/**
 * What GitHub should change after a group was marked (or unmarked): files whose every group is now
 * done become viewed; unmarking a group makes its files not viewed again.
 */
export function viewedChanges(model: ReviewModel, answers: ReviewAnswers, group: Group) {
  const files = filesOf(model, group);
  if (!groupVisit(answers, group.id)) return { viewed: [], unviewed: files };
  const done = (path: string) =>
    model.groups.every((g) => !filesOf(model, g).includes(path) || groupVisit(answers, g.id) !== undefined);
  return { viewed: files.filter(done), unviewed: [] };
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
