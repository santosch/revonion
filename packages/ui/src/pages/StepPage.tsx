import { useReview } from "../state/context";
import { BigPicturePage } from "./BigPicturePage";
import { DecisionPage } from "./DecisionPage";
import { DetailsPage } from "./DetailsPage";
import { GroupPage } from "./GroupPage";
import { HarmlessPage } from "./HarmlessPage";
import { StructurePage } from "./StructurePage";
import { SummaryPage } from "./SummaryPage";

/** The page for the step the reviewer is on. */
export function StepPage() {
  const step = useReview((s) => s.step);
  switch (step.kind) {
    case "big-picture":
      return <BigPicturePage />;
    case "structure":
      return <StructurePage />;
    case "group":
      return <GroupPage groupId={step.groupId} />;
    case "details":
      return <DetailsPage groupId={step.groupId} />;
    case "decision":
      return <DecisionPage questionId={step.questionId} />;
    case "harmless":
      return <HarmlessPage />;
    case "summary":
      return <SummaryPage />;
  }
}
