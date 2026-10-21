import { isAnswered, findAnswer } from "../model/answers";
import { useReview } from "../state/context";
import { cx } from "../util";
import { DecisionCard } from "./DecisionCard";

/**
 * The decisions on a page, one at a time. The numbers above the card jump between them and show
 * which are answered; ← and → move through them.
 */
export function DecisionDeck() {
  const { decisions, position, answers, go } = useReview();
  const current = decisions[position.card];
  if (!current) return null;
  return (
    <section aria-label="Decisions" className="or:space-y-3">
      {decisions.length > 1 && (
        <div className="or:flex or:items-center or:gap-3">
          <p className="or:text-[13px] or:text-muted">
            Decision {position.card + 1} of {decisions.length}
          </p>
          <ol className="or:flex or:gap-1">
            {decisions.map((question, i) => {
              const done = isAnswered(findAnswer(answers, question.id));
              return (
                <li key={question.id}>
                  <button
                    type="button"
                    aria-label={`Decision ${i + 1}: ${question.title}${done ? " (answered)" : ""}`}
                    aria-current={i === position.card ? "step" : undefined}
                    onClick={() => go(position.index, i)}
                    className={cx(
                      "or:block or:h-1.5 or:w-6 or:rounded-full or:transition-colors",
                      i === position.card
                        ? "or:bg-accent"
                        : done
                          ? "or:bg-harmless/60"
                          : "or:bg-line-strong or:hover:bg-subtle"
                    )}
                  />
                </li>
              );
            })}
          </ol>
        </div>
      )}
      <DecisionCard key={current.id} question={current} />
    </section>
  );
}
