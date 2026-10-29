import { CheckCheck, CircleCheck, Eye } from "lucide-react";
import { useReview } from "../state/context";

/** Whether a group was reviewed or skimmed here, viewed on GitHub, or not seen yet. */
export function VisitStatus({ groupId }: { groupId: string }) {
  const { seen } = useReview();
  const state = seen(groupId);
  if (state === "reviewed")
    return <CircleCheck className="or:size-4 or:shrink-0 or:text-approve-text" aria-label="reviewed" />;
  if (state === "skimmed") return <Eye className="or:size-4 or:shrink-0 or:text-approve-text" aria-label="skimmed" />;
  // Seen elsewhere, not judged in this review: neutral, not green.
  if (state === "viewed-on-github")
    return (
      <CheckCheck className="or:size-4 or:shrink-0 or:text-muted" role="img" aria-label="viewed on GitHub">
        <title>Viewed on GitHub</title>
      </CheckCheck>
    );
  return (
    <span
      className="or:size-3.5 or:shrink-0 or:rounded-full or:border-[1.5px] or:border-line-strong"
      role="img"
      aria-label="not seen yet"
    />
  );
}
