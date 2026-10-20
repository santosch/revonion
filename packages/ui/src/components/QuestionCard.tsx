import type { Question } from "@onion-review/schema";
import { CircleCheck, History } from "lucide-react";
import { useReview } from "../context";
import { findAnswer, isAnswered } from "../model/answers";
import { cx } from "../util";
import { KindBadge } from "./Badges";
import { AnchorView, SnippetView } from "./Code";
import { EvidenceList, FeedbackCheckView } from "./Evidence";
import { Markdown } from "./Markdown";

const anchorKey = (a: Question["anchors"][number]) => `${a.path}:${a.startLine}-${a.endLine}`;

function Extras({ question }: { question: Question }) {
  const { model } = useReview();
  switch (question.kind) {
    case "pattern":
      return question.existing.map((snippet) => (
        <SnippetView
          key={`${snippet.path}:${snippet.startLine}`}
          snippet={snippet}
          label="The established way in this repo"
        />
      ));
    case "atypical":
      return question.typical.map((snippet) => (
        <SnippetView
          key={`${snippet.path}:${snippet.startLine}`}
          snippet={snippet}
          label="What's typical in this repo"
        />
      ));
    case "evidence": {
      const evidence = question.evidenceIds.flatMap((id) => model.evidenceById.get(id) ?? []);
      return evidence.length > 0 ? (
        <div className="or:rounded-md or:border or:border-line or:px-3 or:py-2.5">
          <EvidenceList evidence={evidence} />
        </div>
      ) : null;
    }
    case "feedback": {
      const check = model.feedbackById.get(question.feedbackCheckId);
      return check ? <FeedbackCheckView check={check} /> : null;
    }
    default:
      return null;
  }
}

/** One decision for the reviewer: the facts, the code, the question and the answer. */
export function QuestionCard({ question }: { question: Question }) {
  const { answers, answer } = useReview();
  const current = findAnswer(answers, question.id);
  const done = isAnswered(current);
  const previousOption = question.previousAnswer?.optionId
    ? question.options.find((o) => o.id === question.previousAnswer?.optionId)
    : undefined;
  // Feedback checks show the code inside the check itself.
  const anchors = question.kind === "feedback" ? [] : question.anchors;

  return (
    <article
      data-question-id={question.id}
      className={cx(
        "or:overflow-hidden or:rounded-lg or:border or:bg-surface or:shadow-xs",
        done ? "or:border-line" : "or:border-accent/40"
      )}
    >
      <header className="or:flex or:flex-wrap or:items-start or:gap-x-3 or:gap-y-1.5 or:px-4 or:pt-4">
        <KindBadge question={question} />
        <h4 className="or:min-w-48 or:flex-1 or:font-semibold or:leading-snug">{question.title}</h4>
        {done && (
          <span className="or:inline-flex or:shrink-0 or:items-center or:gap-1 or:text-xs or:text-harmless">
            <CircleCheck className="or:size-4" aria-hidden /> answered
          </span>
        )}
      </header>

      <div className="or:space-y-3 or:px-4 or:py-3">
        <Markdown className="or:text-[13.5px]">{question.context}</Markdown>
        {anchors.map((anchor) => (
          <AnchorView key={anchorKey(anchor)} anchor={anchor} />
        ))}
        <Extras question={question} />
        {question.previousAnswer && (
          <div className="or:flex or:gap-2 or:rounded-md or:bg-sunken or:px-3 or:py-2 or:text-xs or:text-muted">
            <History className="or:mt-0.5 or:size-3.5 or:shrink-0" aria-hidden />
            <div>
              <span className="or:font-medium or:text-fg">Round {question.previousAnswer.round}:</span>{" "}
              {previousOption ? `“${previousOption.label}”` : "answered"}
              {question.previousAnswer.comment && <> · {question.previousAnswer.comment}</>}
              <span className="or:block">The code changed since, so the question is back.</span>
            </div>
          </div>
        )}
      </div>

      <div className="or:space-y-2.5 or:border-t or:border-line or:bg-sunken/60 or:px-4 or:py-3">
        <p className="or:font-medium">{question.question}</p>
        <div role="radiogroup" aria-label={question.question} className="or:flex or:flex-wrap or:gap-2">
          {question.options.map((option) => {
            const selected = current?.optionId === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={selected}
                title={option.description}
                onClick={() => answer(question.id, { optionId: selected ? undefined : option.id })}
                className={cx(
                  "or:rounded-md or:border or:px-3 or:py-1.5 or:text-left or:text-[13px] or:transition-colors",
                  selected
                    ? option.stopsReview
                      ? "or:border-needs or:bg-needs or:text-on-accent"
                      : "or:border-accent or:bg-accent or:text-on-accent"
                    : option.stopsReview
                      ? "or:border-needs/50 or:bg-surface or:text-needs or:hover:bg-needs-soft"
                      : "or:border-line or:bg-surface or:hover:border-accent/60 or:hover:bg-accent-soft"
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        <textarea
          aria-label="Comment"
          rows={2}
          value={current?.comment ?? ""}
          onChange={(event) => answer(question.id, { comment: event.target.value })}
          placeholder="Comment (optional). It goes to GitHub with your answer."
          className="or:block or:w-full or:resize-y or:rounded-md or:border or:border-line or:bg-surface or:px-3 or:py-2 or:text-[13px] or:placeholder:text-subtle or:focus:border-accent or:focus:outline-none"
        />
      </div>
    </article>
  );
}

export function QuestionList({ questions, title }: { questions: Question[]; title?: string }) {
  if (questions.length === 0) return null;
  return (
    <section className="or:space-y-3">
      {title && <h3 className="or:text-xs or:font-semibold or:tracking-wide or:text-muted or:uppercase">{title}</h3>}
      {questions.map((question) => (
        <QuestionCard key={question.id} question={question} />
      ))}
    </section>
  );
}
