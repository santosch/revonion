import type { Group, LayerId, Question } from "@revonion/schema";
import { groupQuestions, layerQuestions, type ReviewModel } from "./review-model";

/**
 * One page of the review. The review is one line of pages, walked group by group: the big picture
 * and its decisions, the structure and its decisions, then each group in story order (its page,
 * its decisions, its details and the decisions about its code), the proven-harmless groups, and
 * the submit page. Every page shows one thing.
 */
export type Step =
  | { kind: "big-picture" }
  | { kind: "structure" }
  | { kind: "group"; groupId: string }
  | { kind: "details"; groupId: string }
  /** `groupId` is set for decisions that belong to a group. */
  | { kind: "decision"; layer: LayerId; questionId: string; groupId?: string }
  | { kind: "harmless" }
  | { kind: "summary" };

export function stepKey(step: Step): string {
  switch (step.kind) {
    case "group":
    case "details":
      return `${step.kind}:${step.groupId}`;
    case "decision":
      return `decision:${step.questionId}`;
    default:
      return step.kind;
  }
}

/** The onion layer a page belongs to; null on the submit page, which is all of them. */
export function layerOf(step: Step): LayerId | null {
  switch (step.kind) {
    case "big-picture":
      return "big-picture";
    case "structure":
    case "group":
      return "architecture";
    case "details":
    case "harmless":
      return "details";
    case "decision":
      return step.layer;
    case "summary":
      return null;
  }
}

/** The group a step belongs to: its page, its details, or one of its decisions. */
export function groupOf(step: Step): string | undefined {
  if (step.kind === "group" || step.kind === "details") return step.groupId;
  if (step.kind === "decision") return step.groupId;
  return undefined;
}

/** A group's decisions asked on its own pages (big-picture decisions are asked up front). */
export function ownDecisions(model: ReviewModel, group: Group): Question[] {
  return (model.questionsByGroup.get(group.id) ?? []).filter((q) => q.layer !== "big-picture");
}

/** Proven-harmless groups without decisions of their own wait on one page at the end. */
export function waitsAsHarmless(model: ReviewModel, group: Group): boolean {
  return group.triage.level === "verified-harmless" && ownDecisions(model, group).length === 0;
}

/**
 * Whether a group gets a page of its code: when it needs the reviewer. Other groups show their code
 * folded on their own page, and decisions about it follow that page.
 */
export function hasDetails(group: Group): boolean {
  return group.triage.level === "needs-you";
}

/** The groups walked one by one, in story order. */
export function walkedGroups(model: ReviewModel): Group[] {
  return model.groups.filter((g) => !waitsAsHarmless(model, g));
}

/** Whether the review has a structure page: something spans groups, or the PR has several. */
function hasStructure(model: ReviewModel): boolean {
  const { architecture } = model.bundle.layers;
  return (
    walkedGroups(model).length > 1 ||
    architecture.explanation.trim() !== "" ||
    architecture.dependencyChanges.length > 0 ||
    layerQuestions(model, "architecture").length > 0
  );
}

const decision = (question: Question, groupId?: string): Step => ({
  kind: "decision",
  layer: question.layer,
  questionId: question.id,
  ...(groupId ? { groupId } : {}),
});

/** The whole path, in the order the reviewer walks it. */
export function buildPath(model: ReviewModel): Step[] {
  const steps: Step[] = [{ kind: "big-picture" }];
  // A big-picture decision is asked up front, whichever group it is about.
  for (const question of model.questionsByLayer["big-picture"]) steps.push(decision(question));
  if (hasStructure(model)) {
    steps.push({ kind: "structure" });
    for (const question of layerQuestions(model, "architecture")) steps.push(decision(question));
  }
  for (const group of walkedGroups(model)) {
    steps.push({ kind: "group", groupId: group.id });
    for (const question of groupQuestions(model, group.id, "architecture")) steps.push(decision(question, group.id));
    if (hasDetails(group)) steps.push({ kind: "details", groupId: group.id });
    for (const question of groupQuestions(model, group.id, "details")) steps.push(decision(question, group.id));
  }
  for (const question of layerQuestions(model, "details")) steps.push(decision(question));
  if (model.groups.some((g) => waitsAsHarmless(model, g))) steps.push({ kind: "harmless" });
  steps.push({ kind: "summary" });
  return steps;
}

/** The decision a step asks, if it is a decision page. */
export function decisionOn(model: ReviewModel, step: Step): Question | undefined {
  return step.kind === "decision" ? model.questionById.get(step.questionId) : undefined;
}

/** A group's decision pages on one layer, in order, with their places in the path. */
export function groupDecisionSteps(path: Step[], groupId: string, layer: LayerId) {
  return path.flatMap((step, index) =>
    step.kind === "decision" && step.layer === layer && step.groupId === groupId ? [{ step, index }] : []
  );
}

export function stepForQuestion(path: Step[], questionId: string): number {
  return path.findIndex((step) => step.kind === "decision" && step.questionId === questionId);
}

/** A group's page, or the harmless page for a group that waits there. */
export function stepForGroup(path: Step[], groupId: string): number {
  const index = path.findIndex((step) => step.kind === "group" && step.groupId === groupId);
  return index >= 0 ? index : path.findIndex((step) => step.kind === "harmless");
}

/**
 * The page that shows lines of a file of the PR: the code page of the group whose change holds
 * them, or its page where it has no code page; -1 for lines no change of the PR holds.
 */
export function stepForLines(
  model: ReviewModel,
  path: Step[],
  at: { path: string; side: "old" | "new"; startLine: number }
): number {
  const file = model.bundle.files.find((f) => f.path === at.path || (at.side === "old" && f.previousPath === at.path));
  const hunk = file?.hunks.find((h) => {
    const [start, count] = at.side === "old" ? [h.oldStart, h.oldLines] : [h.newStart, h.newLines];
    return at.startLine >= start && at.startLine < start + Math.max(count, 1);
  });
  const group = hunk && model.groupByHunk.get(hunk.id);
  return group ? stepForGroupCode(path, group.id) : -1;
}

/** A group's code page, or its page where it has none. */
export function stepForGroupCode(path: Step[], groupId: string): number {
  const details = path.findIndex((step) => step.kind === "details" && step.groupId === groupId);
  return details >= 0 ? details : stepForGroup(path, groupId);
}

export function stepForKind(path: Step[], kind: "big-picture" | "structure" | "harmless" | "summary"): number {
  return path.findIndex((step) => step.kind === kind);
}

/**
 * Where a page sits in the sidebar: top-level rows (the big picture, the structure, each group,
 * the harmless page, the submit page and decisions of no group), the pages under them, and the
 * decisions under a group's details.
 */
export function parentOf(path: Step[], index: number): number | undefined {
  const step = path[index];
  if (!step || step.kind !== "decision")
    return step?.kind === "details" ? stepOf(path, "group", step.groupId) : undefined;
  if (step.layer === "big-picture") return stepForKind(path, "big-picture");
  if (!step.groupId) return step.layer === "architecture" ? stepForKind(path, "structure") : undefined;
  const page = step.layer === "details" ? stepOf(path, "details", step.groupId) : undefined;
  return page ?? stepOf(path, "group", step.groupId);
}

function stepOf(path: Step[], kind: "group" | "details", groupId: string): number | undefined {
  const index = path.findIndex((s) => s.kind === kind && s.groupId === groupId);
  return index >= 0 ? index : undefined;
}

/** A step's name in the navigation. */
export function stepLabel(model: ReviewModel, step: Step): string {
  switch (step.kind) {
    case "big-picture":
      return "Big picture";
    case "structure":
      return "Structure";
    case "details":
      return "Code";
    case "harmless":
      return "Proven harmless";
    case "summary":
      return "Submit";
    case "group":
      return model.groupById.get(step.groupId)?.title ?? step.groupId;
    case "decision":
      return model.questionById.get(step.questionId)?.title ?? step.questionId;
  }
}

/** Sections need enough groups to be worth a heading; below that the groups have one heading. */
export const MIN_GROUPS_FOR_SECTIONS = 6;

/** The heading a group's row starts under in the sidebar, when it starts a new one. */
export function sectionOf(model: ReviewModel, group: Group): string | undefined {
  return walkedGroups(model).length >= MIN_GROUPS_FOR_SECTIONS ? group.section : undefined;
}

/** The pages the breadcrumbs name, from the outermost: section, group, details, the page itself. */
export function trail(model: ReviewModel, path: Step[], index: number): { label: string; index?: number }[] {
  const chain: number[] = [];
  for (let at: number | undefined = index; at !== undefined; at = parentOf(path, at)) chain.unshift(at);
  const crumbs: { label: string; index?: number }[] = [];
  const groupId = groupOf(path[index]!);
  const group = groupId ? model.groupById.get(groupId) : undefined;
  const section = group ? sectionOf(model, group) : undefined;
  if (section) crumbs.push({ label: section });
  for (const at of chain) crumbs.push({ label: stepLabel(model, path[at]!), index: at });
  return crumbs;
}

/** A line of the sidebar: a heading between groups, or a page at its depth. */
export type SidebarLine =
  /** `before`: the page it stands before (a section's name may come back later). */
  { kind: "heading"; label: string; before: number } | { kind: "page"; index: number; depth: number };

/** The top-level row a page is under (itself, if it is one). */
export function rootOf(path: Step[], index: number): number {
  let row = index;
  for (let up = parentOf(path, row); up !== undefined; up = parentOf(path, row)) row = up;
  return row;
}

/**
 * The sidebar: every top-level row, the pages under the one you're in, and the headings between
 * the groups (one "Groups" heading, or the sections of a PR with many groups).
 */
export function sidebarLines(model: ReviewModel, path: Step[], current: number): SidebarLine[] {
  const open = rootOf(path, current);
  const sectioned = walkedGroups(model).some((g) => sectionOf(model, g) !== undefined);
  const lines: SidebarLine[] = [];
  let lastSection: string | undefined;
  let groupsStarted = false;
  let finishing = false;
  let acrossGroups = false;
  path.forEach((step, index) => {
    let depth = 0;
    for (let up = parentOf(path, index); up !== undefined; up = parentOf(path, up)) depth++;
    if (depth > 0 && rootOf(path, index) !== open) return;
    if (step.kind === "group") {
      const group = model.groupById.get(step.groupId);
      const section = group ? sectionOf(model, group) : undefined;
      if (sectioned && section && section !== lastSection)
        lines.push({ kind: "heading", label: section, before: index });
      if (!sectioned && !groupsStarted) lines.push({ kind: "heading", label: "Groups", before: index });
      lastSection = section;
      groupsStarted = true;
    }
    // What comes after the groups isn't part of the last section: decisions about code of the PR
    // as a whole, then the review's end.
    if (groupsStarted && depth === 0 && step.kind !== "group") {
      const finish = step.kind === "harmless" || step.kind === "summary";
      if (finish && !finishing) {
        lines.push({ kind: "heading", label: "Finish", before: index });
        finishing = true;
      } else if (!finish && !acrossGroups) {
        lines.push({ kind: "heading", label: "Across the PR", before: index });
        acrossGroups = true;
      }
    }
    lines.push({ kind: "page", index, depth });
  });
  return lines;
}
