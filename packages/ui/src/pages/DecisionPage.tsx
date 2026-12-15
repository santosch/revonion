import { Page } from "../primitives/Page";
import { Decision } from "../review/Decision";
import { useReview } from "../state/context";

/** One decision per page; the breadcrumbs above say which layer and group it belongs to. */
export function DecisionPage({ questionId }: { questionId: string }) {
  const model = useReview((s) => s.model);
  const question = model.questionById.get(questionId);
  if (!question) return null;
  return (
    <Page>
      <Decision key={question.id} question={question} />
    </Page>
  );
}
