import { LAYER_INFO } from "../model/review-model";
import { Page } from "../primitives/Page";
import { Eyebrow } from "../primitives/Typography";
import { Decision } from "../review/Decision";
import { useReview } from "../state/context";

/** A decision that belongs to no group (or to layer 1): a page of its own. */
export function DecisionPage({ questionId }: { questionId: string }) {
  const { model, path, step } = useReview();
  const question = model.questionById.get(questionId);
  if (!question || step.kind !== "decision") return null;
  const siblings = path.filter((s) => s.kind === "decision" && s.layer === step.layer);
  const number = siblings.findIndex((s) => s.kind === "decision" && s.questionId === questionId) + 1;
  return (
    <Page width="wide">
      <div className="or:space-y-3">
        <Eyebrow>
          {LAYER_INFO[step.layer].title} · decision {number} of {siblings.length}
        </Eyebrow>
        <Decision key={question.id} question={question} />
      </div>
    </Page>
  );
}
