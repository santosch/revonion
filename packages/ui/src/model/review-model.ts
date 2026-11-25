import {
  movedBlocks,
  type Evidence,
  type FeedbackCheck,
  type FileChange,
  type Group,
  type Hunk,
  type LayerId,
  type MovedBlock,
  type Question,
  type ReviewBundle,
  type Warning,
} from "@revonion/schema";

export const LAYERS: readonly LayerId[] = ["big-picture", "architecture", "details"];

export const LAYER_INFO: Record<LayerId, { number: number; title: string; purpose: string }> = {
  "big-picture": {
    number: 1,
    title: "Big picture",
    purpose: "Why does this PR exist, and should we build it like this? Check the problem and the scope first.",
  },
  "architecture": {
    number: 2,
    title: "Architecture",
    purpose: "The shape of the change: new modules, types and dependencies, and patterns others will copy.",
  },
  "details": {
    number: 3,
    title: "Details",
    purpose: "The code itself, where it matters: risky spots, atypical code and the evidence that it works.",
  },
};

export interface HunkRef {
  hunk: Hunk;
  file: FileChange;
}

/** A group's hunks, collected per file in the order the files appear in the bundle. */
export interface GroupFile {
  file: FileChange;
  hunks: Hunk[];
}

export interface ReviewModel {
  bundle: ReviewBundle;
  /** Sorted by reading order. */
  groups: Group[];
  groupById: Map<string, Group>;
  hunkById: Map<string, HunkRef>;
  groupByHunk: Map<string, Group>;
  /** Per layer, highest priority first. */
  questionsByLayer: Record<LayerId, Question[]>;
  /** Per group and layer, highest priority first. */
  questionsByGroup: Map<string, Question[]>;
  questionById: Map<string, Question>;
  /** Each group's warnings, in the bundle's order. */
  warningsByGroup: Map<string, Warning[]>;
  evidenceById: Map<string, Evidence>;
  feedbackById: Map<string, FeedbackCheck>;
  /** Code the PR moves, by the hunks it leaves and arrives in. */
  movesByHunk: Map<string, MovedBlock[]>;
}

const byPriority = (a: Question, b: Question) => b.priority - a.priority;

function movesByHunk(moves: MovedBlock[]): Map<string, MovedBlock[]> {
  const map = new Map<string, MovedBlock[]>();
  for (const move of moves) {
    for (const id of new Set([move.from.hunkId, move.to.hunkId])) map.set(id, [...(map.get(id) ?? []), move]);
  }
  return map;
}

/** Items by a key, each list in the items' order. */
function byKey<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  return map;
}

export function buildModel(bundle: ReviewBundle): ReviewModel {
  const groups = bundle.groups.toSorted((a, b) => a.order - b.order);
  const hunkById = new Map<string, HunkRef>();
  for (const file of bundle.files) {
    for (const hunk of file.hunks) hunkById.set(hunk.id, { hunk, file });
  }

  const questions = bundle.questions.toSorted(byPriority);
  const questionsByLayer: Record<LayerId, Question[]> = { "big-picture": [], "architecture": [], "details": [] };
  const questionsByGroup = new Map<string, Question[]>();
  for (const question of questions) {
    questionsByLayer[question.layer].push(question);
    if (question.groupId) {
      const list = questionsByGroup.get(question.groupId) ?? [];
      list.push(question);
      questionsByGroup.set(question.groupId, list);
    }
  }

  return {
    bundle,
    groups,
    groupById: new Map(groups.map((g) => [g.id, g])),
    hunkById,
    groupByHunk: new Map(groups.flatMap((g) => g.hunkIds.map((id) => [id, g] as const))),
    questionsByLayer,
    questionsByGroup,
    questionById: new Map(questions.map((q) => [q.id, q])),
    warningsByGroup: byKey(bundle.warnings, (w) => w.groupId),
    evidenceById: new Map(bundle.evidence.map((e) => [e.id, e])),
    feedbackById: new Map(bundle.feedbackChecks.map((c) => [c.id, c])),
    movesByHunk: movesByHunk(movedBlocks(bundle.files)),
  };
}

export function groupFiles(model: ReviewModel, group: Group): GroupFile[] {
  const byPath = new Map<string, GroupFile>();
  for (const hunkId of group.hunkIds) {
    const ref = model.hunkById.get(hunkId);
    if (!ref) continue;
    const entry = byPath.get(ref.file.path) ?? { file: ref.file, hunks: [] };
    entry.hunks.push(ref.hunk);
    byPath.set(ref.file.path, entry);
  }
  for (const path of group.paths) {
    const file = model.bundle.files.find((f) => f.path === path);
    if (file && !byPath.has(path)) byPath.set(path, { file, hunks: [] });
  }
  const order = new Map(model.bundle.files.map((f, i) => [f.path, i]));
  return [...byPath.values()]
    .map((entry) => ({ ...entry, hunks: entry.hunks.toSorted((a, b) => a.newStart - b.newStart) }))
    .toSorted((a, b) => (order.get(a.file.path) ?? 0) - (order.get(b.file.path) ?? 0));
}

export function groupStats(model: ReviewModel, group: Group) {
  let additions = 0;
  let deletions = 0;
  for (const { hunks } of groupFiles(model, group)) {
    for (const hunk of hunks) {
      for (const line of hunk.patch.split("\n")) {
        if (line.startsWith("+")) additions++;
        else if (line.startsWith("-")) deletions++;
      }
    }
  }
  return { files: groupFiles(model, group).length, additions, deletions };
}

/** Questions of one layer that belong to no group. */
export function layerQuestions(model: ReviewModel, layer: LayerId): Question[] {
  return model.questionsByLayer[layer].filter((q) => !q.groupId);
}

/** Questions of one layer that belong to the given group. */
export function groupQuestions(model: ReviewModel, groupId: string, layer: LayerId): Question[] {
  return (model.questionsByGroup.get(groupId) ?? []).filter((q) => q.layer === layer);
}
