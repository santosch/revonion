import { ArrowRight } from "lucide-react";
import { groupStats } from "../model/review-model";
import { useReview } from "../state/context";
import { TriageDot } from "./tags";
import { VisitStatus } from "./VisitStatus";
import { RowButton, RowList } from "../primitives/RowList";

/** The groups in reading order, each opening its page in the given layer. */
export function GroupList({ layer, showVisits = false }: { layer: "architecture" | "details"; showVisits?: boolean }) {
  const { model, goToGroup } = useReview();
  return (
    <RowList ordered>
      {model.groups.map((group) => {
        const stats = groupStats(model, group);
        return (
          <RowButton key={group.id} onClick={() => goToGroup(group.id, layer)} className="or:gap-3 or:py-3">
            {showVisits ? <VisitStatus groupId={group.id} /> : <TriageDot triage={group.triage} />}
            <span className="or:min-w-0 or:flex-1">
              <span className="or:block or:truncate or:font-medium">{group.title}</span>
              <span className="or:block or:truncate or:text-[13px] or:text-muted">{group.triage.reason}</span>
            </span>
            <span className="or:hidden or:shrink-0 or:font-mono or:text-xs or:sm:block">
              <span className="or:text-add">+{stats.additions}</span>{" "}
              <span className="or:text-del">−{stats.deletions}</span>
            </span>
            <ArrowRight
              className="or:size-4 or:shrink-0 or:text-subtle or:transition-colors or:group-hover:text-accent"
              aria-hidden
            />
          </RowButton>
        );
      })}
    </RowList>
  );
}
