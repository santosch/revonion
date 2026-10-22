import { CircleCheck, Eye } from "lucide-react";
import { groupVisit } from "../model/answers";
import { useReview } from "../state/context";

/** Whether a group was reviewed, skimmed or not yet seen. */
export function VisitStatus({ groupId }: { groupId: string }) {
  const { answers } = useReview();
  const state = groupVisit(answers, groupId);
  if (state === "reviewed")
    return <CircleCheck className="or:size-4 or:shrink-0 or:text-approve-text" aria-label="reviewed" />;
  if (state === "skimmed") return <Eye className="or:size-4 or:shrink-0 or:text-approve-text" aria-label="skimmed" />;
  return (
    <span
      className="or:size-3.5 or:shrink-0 or:rounded-full or:border-[1.5px] or:border-line-strong"
      role="img"
      aria-label="not seen yet"
    />
  );
}
