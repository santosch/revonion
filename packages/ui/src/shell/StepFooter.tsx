import { CircleCheck, Eye } from "lucide-react";
import { groupVisit } from "../model/answers";
import { groupOf, layerOf } from "../model/path";
import { LAYER_INFO, LAYERS } from "../model/review-model";
import { Button } from "../primitives/Button";
import { useReview } from "../state/context";

/** The one bar at the bottom: back, where you are, and the next step. */
export function StepFooter() {
  const { model, answers, path, position, step, next, previous, visit, go } = useReview();
  const isLast = position.index >= path.length - 1;
  // In layer 3, a group's page and its decision pages can mark the group as seen.
  const groupId = layerOf(step) === "details" ? groupOf(step) : undefined;
  const group = groupId ? model.groupById.get(groupId) : undefined;
  const visited = group ? groupVisit(answers, group.id) : undefined;
  const nextStep = path[position.index + 1];

  const nextLabel =
    step.kind === "checkpoint"
      ? LAYERS[LAYERS.indexOf(step.layer) + 1]
        ? `Continue to ${LAYER_INFO[LAYERS[LAYERS.indexOf(step.layer) + 1]!].title.toLowerCase()}`
        : "Continue to submit"
      : nextStep?.kind === "decision" && nextStep.groupId && nextStep.groupId === groupOf(step)
        ? "Next decision"
        : "Next";

  const visitAndGo = (state: "reviewed" | "skimmed") => {
    if (!group) return;
    visit(group.id, state);
    go(position.index + 1);
  };

  return (
    <footer className="or:flex or:h-14 or:shrink-0 or:items-center or:gap-3 or:border-t or:border-line or:px-4">
      <Button variant="quiet" onClick={previous} disabled={position.index === 0} shortcut="←">
        Back
      </Button>
      <span className="or:ml-auto" />
      {group &&
        (visited ? (
          <span className="or:inline-flex or:items-center or:gap-1.5 or:text-[13px] or:text-approve-text">
            {visited === "reviewed" ? (
              <CircleCheck className="or:size-4" aria-hidden />
            ) : (
              <Eye className="or:size-4" aria-hidden />
            )}
            {visited === "reviewed" ? "Reviewed" : "Skimmed"}
          </span>
        ) : group.triage.level === "needs-you" ? (
          <Button onClick={() => visitAndGo("reviewed")} shortcut="r">
            Reviewed, next
          </Button>
        ) : (
          <Button onClick={() => visitAndGo("skimmed")} shortcut="s">
            Skimmed, next
          </Button>
        ))}
      <Button variant="primary" onClick={next} disabled={isLast} shortcut="→">
        {nextLabel}
      </Button>
    </footer>
  );
}
