import { useReview } from "../state/context";
import { Decision } from "./Decision";

/**
 * The decisions on a page, one at a time; ← and → move through them, and the map on the left lists
 * them under the group.
 */
export function DecisionDeck() {
  const { decisions, position } = useReview();
  const current = decisions[position.card];
  if (!current) return null;
  return (
    <section aria-label="Decisions" className="or:scroll-mt-4 or:space-y-6 or:border-t or:border-line or:pt-8">
      <p className="or:text-[13px] or:text-muted">
        {decisions.length === 1 ? "Your decision" : `Decision ${position.card + 1} of ${decisions.length}`}
      </p>
      <Decision key={current.id} question={current} />
    </section>
  );
}
