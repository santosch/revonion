import type { Question } from "@revonion/schema";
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
    <div role="radiogroup" aria-label={question.question} className="rv:space-y-1.5">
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
              "rv:flex rv:w-full rv:items-start rv:gap-3 rv:rounded-lg rv:border rv:px-3.5 rv:py-2.5 rv:text-left rv:transition-colors",
              isSelected
                ? option.stopsReview
                  ? "rv:border-needs rv:bg-needs-soft"
                  : "rv:border-accent rv:bg-accent-soft"
                : "rv:border-line rv:transition-colors rv:hover:border-line-strong rv:hover:bg-sunken/60"
            )}
          >
            <span className="rv:mt-px">{i < 9 ? <Kbd>{i + 1}</Kbd> : null}</span>
            <span className="rv:min-w-0 rv:flex-1">
              <span className={cx("rv:block", option.stopsReview && "rv:text-needs-text")}>{option.label}</span>
              {option.description && (
                <span className="rv:block rv:text-[13px] rv:text-muted">{option.description}</span>
              )}
            </span>
            {isSelected && (
              <Check
                className={cx(
                  "rv:mt-0.5 rv:size-4 rv:shrink-0",
                  option.stopsReview ? "rv:text-needs-text" : "rv:text-accent"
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
