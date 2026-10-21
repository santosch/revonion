import { useReview } from "../state/context";
import { CheckpointPage } from "./CheckpointPage";
import { DecisionPage } from "./DecisionPage";
import { GroupPage } from "./GroupPage";
import { IntroPage } from "./IntroPage";
import { SummaryPage } from "./SummaryPage";

/** The page for the step the reviewer is on. */
export function StepPage() {
  const { step } = useReview();
  switch (step.kind) {
    case "intro":
      return <IntroPage layer={step.layer} />;
    case "group":
      return <GroupPage groupId={step.groupId} layer={step.layer} />;
    case "decision":
      return <DecisionPage questionId={step.questionId} />;
    case "checkpoint":
      return <CheckpointPage layer={step.layer} />;
    case "summary":
      return <SummaryPage />;
  }
}
