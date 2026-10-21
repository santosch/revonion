import { CircleCheck, Eye } from "lucide-react";
import { groupVisit } from "../model/answers";
import { LAYER_INFO, LAYERS } from "../model/review-model";
import { Button } from "../primitives/Button";
import { useReview } from "../state/context";

/** The one bar at the bottom: back, where you are, and the next step. */
export function StepFooter() {
  const { model, answers, path, position, step, decisions, next, previous, visit, go } = useReview();
  const isLast = position.index >= path.length - 1;
  const moreDecisions = position.card < decisions.length - 1;
  const group = step.kind === "group" && step.layer === "details" ? model.groupById.get(step.groupId) : undefined;
  const visited = group ? groupVisit(answers, group.id) : undefined;

  const nextLabel = moreDecisions
    ? "Next decision"
    : step.kind === "checkpoint"
      ? LAYERS[LAYERS.indexOf(step.layer) + 1]
        ? `Continue to ${LAYER_INFO[LAYERS[LAYERS.indexOf(step.layer) + 1]!].title.toLowerCase()}`
        : "See the summary"
      : "Next";

  const visitAndGo = (state: "reviewed" | "skimmed") => {
    if (!group) return;
    visit(group.id, state);
    go(position.index + 1);
  };

  return (
    <footer className="or:flex or:h-14 or:shrink-0 or:items-center or:gap-3 or:border-t or:border-line or:px-4">
      <Button variant="quiet" onClick={previous} disabled={position.index === 0 && position.card === 0} shortcut="←">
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
      <Button variant="primary" onClick={next} disabled={isLast && !moreDecisions} shortcut="→">
        {nextLabel}
      </Button>
    </footer>
  );
}
