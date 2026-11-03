import type { Question } from "@onion-review/schema";
import { Check } from "lucide-react";
import { Kbd } from "../primitives/Kbd";
import { cx } from "../util";

/** A decision's options, numbered for the keyboard (1–9). Choosing a chosen option clears it. */
export function OptionList({
  question,
  selected,
  onChoose,
}: {
  question: Question;
  selected: string | undefined;
  onChoose: (optionId: string | undefined) => void;
}) {
  return (
    <div role="radiogroup" aria-label={question.question} className="or:space-y-1.5">
      {question.options.map((option, i) => {
        const isSelected = selected === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onChoose(isSelected ? undefined : option.id)}
            className={cx(
              "or:flex or:w-full or:items-start or:gap-3 or:rounded-lg or:border or:px-3.5 or:py-2.5 or:text-left or:transition-colors",
              isSelected
                ? option.stopsReview
                  ? "or:border-needs or:bg-needs-soft"
                  : "or:border-accent or:bg-accent-soft"
                : "or:border-line or:transition-colors or:hover:border-line-strong or:hover:bg-sunken/60"
            )}
          >
            <span className="or:mt-px">{i < 9 ? <Kbd>{i + 1}</Kbd> : null}</span>
            <span className="or:min-w-0 or:flex-1">
              <span className={cx("or:block", option.stopsReview && "or:text-needs-text")}>{option.label}</span>
              {option.description && (
                <span className="or:block or:text-[13px] or:text-muted">{option.description}</span>
              )}
            </span>
            {isSelected && (
              <Check
                className={cx(
                  "or:mt-0.5 or:size-4 or:shrink-0",
                  option.stopsReview ? "or:text-needs-text" : "or:text-accent"
                )}
                aria-hidden
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
