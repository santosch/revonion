import { CheckCheck, CircleCheck, Eye } from "lucide-react";
import { useReview } from "../state/context";

/** Whether a group was reviewed or skimmed here, viewed on GitHub, or not seen yet. */
export function VisitStatus({ groupId }: { groupId: string }) {
  const { seen } = useReview();
  const state = seen(groupId);
  if (state === "reviewed")
    return <CircleCheck className="rv:size-4 rv:shrink-0 rv:text-approve-text" aria-label="reviewed" />;
  if (state === "skimmed") return <Eye className="rv:size-4 rv:shrink-0 rv:text-approve-text" aria-label="skimmed" />;
  // Seen elsewhere, not judged in this review: neutral, not green.
  if (state === "viewed-on-github")
    return (
      <span data-rv-tip="Viewed on GitHub" className="rv:inline-flex rv:shrink-0">
        <CheckCheck className="rv:size-4 rv:text-muted" role="img" aria-label="viewed on GitHub" />
      </span>
    );
  return (
    <span
      className="rv:size-3.5 rv:shrink-0 rv:rounded-full rv:border-[1.5px] rv:border-line-strong"
      role="img"
      aria-label="not seen yet"
    />
  );
}
