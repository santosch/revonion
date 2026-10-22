import type { LayerId, Question } from "@onion-review/schema";
import { groupQuestions, LAYERS, layerQuestions, type ReviewModel } from "./review-model";

/**
 * One page of the review. The review is a path through these, layer by layer: intro, then each
 * group's page followed by one page per decision of that group, then the layer's other decisions,
 * then the checkpoint; at the end the summary. Every page shows one thing.
 */
export type Step =
  | { kind: "intro"; layer: LayerId }
  | { kind: "group"; layer: "architecture" | "details"; groupId: string }
  /** `groupId` is set for decisions that follow their group's page. */
  | { kind: "decision"; layer: LayerId; questionId: string; groupId?: string }
  | { kind: "checkpoint"; layer: LayerId }
  | { kind: "summary" };

export function stepKey(step: Step): string {
  switch (step.kind) {
    case "intro":
    case "checkpoint":
      return `${step.kind}:${step.layer}`;
    case "group":
      return `group:${step.layer}:${step.groupId}`;
    case "decision":
      return `decision:${step.questionId}`;
    case "summary":
      return "summary";
  }
}

export function layerOf(step: Step): LayerId | null {
  return step.kind === "summary" ? null : step.layer;
}

/** The group a step belongs to: a group's page, or one of its decisions. */
export function groupOf(step: Step): string | undefined {
  if (step.kind === "group") return step.groupId;
  if (step.kind === "decision") return step.groupId;
  return undefined;
}

/**
 * The whole path. Layer 1 has no group pages: each of its decisions gets a page. Layer 2 visits
 * the groups that have structure to look at or decisions to make; layer 3 visits every group,
 * since every group must be seen at least once.
 */
export function buildPath(model: ReviewModel): Step[] {
  const steps: Step[] = [];
  for (const layer of LAYERS) {
    steps.push({ kind: "intro", layer });
    if (layer === "big-picture") {
      for (const question of model.questionsByLayer[layer]) {
        steps.push({ kind: "decision", layer, questionId: question.id });
      }
    } else {
      for (const group of model.groups) {
        const decisions = groupQuestions(model, group.id, layer);
        if (layer === "architecture" && group.outline.length === 0 && decisions.length === 0) continue;
        steps.push({ kind: "group", layer, groupId: group.id });
        for (const question of decisions) {
          steps.push({ kind: "decision", layer, questionId: question.id, groupId: group.id });
        }
      }
      for (const question of layerQuestions(model, layer)) {
        steps.push({ kind: "decision", layer, questionId: question.id });
      }
    }
    steps.push({ kind: "checkpoint", layer });
  }
  steps.push({ kind: "summary" });
  return steps;
}

/** The decision a step asks, if it is a decision page. */
export function decisionOn(model: ReviewModel, step: Step): Question | undefined {
  return step.kind === "decision" ? model.questionById.get(step.questionId) : undefined;
}

/** A group's decision pages in one layer, in order, with their places in the path. */
export function groupDecisionSteps(path: Step[], groupId: string, layer: LayerId) {
  return path.flatMap((step, index) =>
    step.kind === "decision" && step.layer === layer && step.groupId === groupId ? [{ step, index }] : []
  );
}

export function stepForQuestion(path: Step[], question: Question): number {
  return path.findIndex((step) => step.kind === "decision" && step.questionId === question.id);
}

export function stepForGroup(path: Step[], groupId: string, layer: "architecture" | "details"): number {
  return path.findIndex((step) => step.kind === "group" && step.layer === layer && step.groupId === groupId);
}

export function stepForLayer(path: Step[], layer: LayerId): number {
  return path.findIndex((step) => step.kind === "intro" && step.layer === layer);
}

/** A step's name in the navigation. */
export function stepLabel(model: ReviewModel, step: Step): string {
  switch (step.kind) {
    case "intro":
      return "Overview";
    case "checkpoint":
      return "Checkpoint";
    case "summary":
      return "Summary";
    case "group":
      return model.groupById.get(step.groupId)?.title ?? step.groupId;
    case "decision":
      return model.questionById.get(step.questionId)?.title ?? step.questionId;
  }
}

/**
 * Where a group or decision page sits among its siblings: groups among the layer's groups, a
 * group's decisions among that group's decisions, other decisions among the layer's others.
 */
export function stepPosition(path: Step[], step: Step): { number: number; total: number } | undefined {
  if (step.kind !== "group" && step.kind !== "decision") return undefined;
  const siblings = path.filter((s) =>
    step.kind === "group"
      ? s.kind === "group" && s.layer === step.layer
      : s.kind === "decision" && s.layer === step.layer && s.groupId === step.groupId
  );
  const number = siblings.findIndex((s) => stepKey(s) === stepKey(step)) + 1;
  return number > 0 ? { number, total: siblings.length } : undefined;
}
