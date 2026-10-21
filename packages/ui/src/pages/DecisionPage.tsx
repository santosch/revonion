import { ArrowLeft } from "lucide-react";
import { groupDecisionSteps } from "../model/path";
import { LAYER_INFO } from "../model/review-model";
import { Page } from "../primitives/Page";
import { Eyebrow } from "../primitives/Typography";
import { Decision } from "../review/Decision";
import { useReview } from "../state/context";

/** One decision per page. Decisions of a group say which group they belong to. */
export function DecisionPage({ questionId }: { questionId: string }) {
  const { model, path, step, goToGroup } = useReview();
  const question = model.questionById.get(questionId);
  if (!question || step.kind !== "decision") return null;
  const group = step.groupId ? model.groupById.get(step.groupId) : undefined;
  const siblings =
    group && step.layer !== "big-picture"
      ? groupDecisionSteps(path, group.id, step.layer).map(({ step: s }) => s)
      : path.filter((s) => s.kind === "decision" && s.layer === step.layer && !s.groupId);
  const number = siblings.findIndex((s) => s.kind === "decision" && s.questionId === questionId) + 1;
  return (
    <Page>
      <div className="or:space-y-1.5">
        <Eyebrow>
          {LAYER_INFO[step.layer].title} · decision {number} of {siblings.length}
        </Eyebrow>
        {group && step.layer !== "big-picture" && (
          <button
            type="button"
            onClick={() => goToGroup(group.id, step.layer === "architecture" ? "architecture" : "details")}
            className="or:inline-flex or:items-center or:gap-1.5 or:text-[13px] or:text-muted or:transition-colors or:hover:text-accent"
          >
            <ArrowLeft className="or:size-3.5" aria-hidden />
            {group.title}
          </button>
        )}
      </div>
      <Decision key={question.id} question={question} />
    </Page>
  );
}
