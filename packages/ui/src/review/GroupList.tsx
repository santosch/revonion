import { ArrowRight } from "lucide-react";
import { groupStats } from "../model/review-model";
import { useReview } from "../state/context";
import { TriageDot } from "./tags";
import { VisitStatus } from "./VisitStatus";

/** The groups in reading order, each opening its page in the given layer. */
export function GroupList({ layer, showVisits = false }: { layer: "architecture" | "details"; showVisits?: boolean }) {
  const { model, goToGroup } = useReview();
  return (
    <ol className="or:divide-y or:divide-line or:border-y or:border-line">
      {model.groups.map((group) => {
        const stats = groupStats(model, group);
        return (
          <li key={group.id}>
            <button
              type="button"
              onClick={() => goToGroup(group.id, layer)}
              className="or:group or:flex or:w-full or:items-center or:gap-3 or:py-3 or:text-left"
            >
              {showVisits ? <VisitStatus groupId={group.id} /> : <TriageDot triage={group.triage} />}
              <span className="or:min-w-0 or:flex-1">
                <span className="or:block or:truncate or:font-medium or:group-hover:text-accent">{group.title}</span>
                <span className="or:block or:truncate or:text-[13px] or:text-muted">{group.triage.reason}</span>
              </span>
              <span className="or:hidden or:shrink-0 or:font-mono or:text-xs or:sm:block">
                <span className="or:text-add">+{stats.additions}</span>{" "}
                <span className="or:text-del">−{stats.deletions}</span>
              </span>
              <ArrowRight className="or:size-4 or:shrink-0 or:text-subtle or:group-hover:text-accent" aria-hidden />
            </button>
          </li>
        );
      })}
    </ol>
  );
}
