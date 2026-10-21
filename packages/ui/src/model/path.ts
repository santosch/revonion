import type { LayerId, Question } from "@onion-review/schema";
import { groupQuestions, LAYERS, layerQuestions, type ReviewModel } from "./review-model";

/**
 * One page of the review. The review is a path through these, layer by layer:
 * intro → groups (with their decisions) → standalone decisions → checkpoint, then the summary.
 */
export type Step =
  | { kind: "intro"; layer: LayerId }
  | { kind: "group"; layer: "architecture" | "details"; groupId: string }
  | { kind: "decision"; layer: LayerId; questionId: string }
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
      for (const question of model.questionsByLayer[layer])
        steps.push({ kind: "decision", layer, questionId: question.id });
    } else {
      for (const group of model.groups) {
        const relevant =
          layer === "details" || group.outline.length > 0 || groupQuestions(model, group.id, layer).length > 0;
        if (relevant) steps.push({ kind: "group", layer, groupId: group.id });
      }
      for (const question of layerQuestions(model, layer))
        steps.push({ kind: "decision", layer, questionId: question.id });
    }
    steps.push({ kind: "checkpoint", layer });
  }
  steps.push({ kind: "summary" });
  return steps;
}

/** The decisions shown on a step's page, in the order they are asked. */
export function decisionsOn(model: ReviewModel, step: Step): Question[] {
  switch (step.kind) {
    case "group":
      return groupQuestions(model, step.groupId, step.layer);
    case "decision": {
      const question = model.questionById.get(step.questionId);
      return question ? [question] : [];
    }
    default:
      return [];
  }
}

/** Where a question is asked: its own page in layer 1 and without a group, else its group's page. */
export function stepForQuestion(path: Step[], question: Question): number {
  return path.findIndex(
    (step) =>
      (step.kind === "decision" && step.questionId === question.id) ||
      (step.kind === "group" && step.layer === question.layer && step.groupId === question.groupId)
  );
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
