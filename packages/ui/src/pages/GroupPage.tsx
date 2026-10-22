import { CircleCheck } from "lucide-react";
import { findAnswer, isAnswered } from "../model/answers";
import { groupDecisionSteps } from "../model/path";
import { Page } from "../primitives/Page";
import { SectionTitle } from "../primitives/Typography";
import { GroupCode } from "../review/GroupCode";
import { GroupHeader } from "../review/GroupHeader";
import { GroupOutline } from "../review/GroupOutline";
import { KIND_ICON } from "../review/kind-icons";
import { useReview } from "../state/context";
import { plural } from "../util";
import { RowButton, RowList } from "../primitives/RowList";

/** The decisions that follow a group's page, so you know what's coming; each opens its page. */
function UpcomingDecisions({ groupId, layer }: { groupId: string; layer: "architecture" | "details" }) {
  const { model, path, answers, go } = useReview();
  const steps = groupDecisionSteps(path, groupId, layer);
  if (steps.length === 0) return null;
  return (
    <section className="or:space-y-2">
      <SectionTitle>{plural(steps.length, "decision")} in this group</SectionTitle>
      <RowList ordered>
        {steps.map(({ step, index }) => {
          if (step.kind !== "decision") return null;
          const question = model.questionById.get(step.questionId);
          if (!question) return null;
          const answered = isAnswered(findAnswer(answers, question.id));
          const Icon = answered ? CircleCheck : KIND_ICON[question.kind];
          return (
            <RowButton key={question.id} onClick={() => go(index)}>
              <Icon className={answered ? "or:size-4 or:text-approve-text" : "or:size-4 or:text-subtle"} aria-hidden />
              {question.title}
            </RowButton>
          );
        })}
      </RowList>
    </section>
  );
}

/** One group on one layer: what it is, its shape (layer 2) or its code (layer 3). */
export function GroupPage({ groupId, layer }: { groupId: string; layer: "architecture" | "details" }) {
  const { model } = useReview();
  const group = model.groupById.get(groupId);
  if (!group) return null;
  return (
    <Page>
      <GroupHeader group={group} />
      <UpcomingDecisions groupId={groupId} layer={layer} />
      {layer === "architecture" && (
        <section className="or:space-y-3">
          <SectionTitle>Its shape</SectionTitle>
          <GroupOutline group={group} />
        </section>
      )}
      {layer === "details" && <GroupCode key={group.id} group={group} />}
    </Page>
  );
}
