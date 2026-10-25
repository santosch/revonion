import type { Question } from "@onion-review/schema";
import { CircleCheck, History, Link2 } from "lucide-react";
import { SnippetBlock } from "../code/SnippetBlock";
import { findAnswer, isAnswered } from "../model/answers";
import { LAYER_INFO, relatedQuestions } from "../model/review-model";
import { Kbd } from "../primitives/Kbd";
import { Markdown } from "../primitives/Markdown";
import { PageHeader } from "../primitives/Typography";
import { useReview } from "../state/context";
import { AnchorExcerpt } from "./AnchorExcerpt";
import { EvidenceList, FeedbackCheckView } from "./Evidence";
import { OptionList } from "./OptionList";
import { KindTag } from "./tags";

const anchorKey = (a: Question["anchors"][number]) => `${a.path}:${a.startLine}-${a.endLine}`;

/** What a question brings beyond its context: the established way, the typical code, evidence. */
function Background({ question }: { question: Question }) {
  const { model } = useReview();
  switch (question.kind) {
    case "pattern":
    case "atypical": {
      const snippets = question.kind === "pattern" ? question.existing : question.typical;
      if (snippets.length === 0) return null;
      return (
        <div className="or:space-y-1.5">
          <p className="or:text-xs or:text-muted">
            {question.kind === "pattern"
              ? "How it's done elsewhere in the repository"
              : "What's typical in this repository"}
          </p>
          {snippets.map((snippet) => (
            <SnippetBlock key={`${snippet.path}:${snippet.startLine}`} snippet={snippet} />
          ))}
        </div>
      );
    }
    case "evidence": {
      const evidence = question.evidenceIds.flatMap((id) => model.evidenceById.get(id) ?? []);
      return evidence.length > 0 ? <EvidenceList evidence={evidence} /> : null;
    }
    case "feedback": {
      const check = model.feedbackById.get(question.feedbackCheckId);
      return check ? <FeedbackCheckView check={check} /> : null;
    }
    default:
      return null;
  }
}

/** The other decisions on the same topic, one link each: asked next to this one, or on another layer. */
function RelatedDecisions({ question }: { question: Question }) {
  const { model, answers, goToQuestion } = useReview();
  const related = relatedQuestions(model, question);
  if (related.length === 0) return null;
  return (
    <div className="or:flex or:flex-wrap or:items-baseline or:gap-x-2 or:gap-y-1 or:text-[13px] or:text-muted">
      <span className="or:inline-flex or:items-center or:gap-1.5">
        <Link2 className="or:size-3.5 or:self-center" aria-hidden />
        {question.topic}, also:
      </span>
      {related.map((q, i) => (
        <span key={q.id} className="or:inline-flex or:items-baseline or:gap-1">
          <button
            type="button"
            onClick={() => goToQuestion(q.id)}
            className="or:inline-flex or:items-center or:gap-1 or:text-fg or:underline or:decoration-line-strong or:underline-offset-2 or:transition-colors or:hover:text-accent or:hover:decoration-accent"
          >
            {isAnswered(findAnswer(answers, q.id)) && (
              <CircleCheck className="or:size-3.5 or:text-approve-text" aria-label="answered" />
            )}
            {q.title}
          </button>
          {q.layer !== question.layer && <span className="or:text-subtle">({LAYER_INFO[q.layer].title})</span>}
          {i < related.length - 1 && <span aria-hidden>·</span>}
        </span>
      ))}
    </div>
  );
}

/**
 * One decision for the reviewer, as a page: the facts, the code, the question, the answer. Text stays
 * in the page's column, code takes the full width, and a hairline sets off the question.
 */
export function Decision({ question }: { question: Question }) {
  const { answers, answer } = useReview();
  const current = findAnswer(answers, question.id);
  const previousOption = question.options.find((o) => o.id === question.previousAnswer?.optionId);
  // A feedback check shows the code inside the check itself.
  const anchors = question.kind === "feedback" ? [] : question.anchors;

  return (
    <article data-current-decision aria-label={question.title} className="or:space-y-6">
      <PageHeader title={question.title} tags={<KindTag question={question} />}>
        <Markdown className="or:text-[15px] or:leading-relaxed">{question.context}</Markdown>
        <RelatedDecisions question={question} />
      </PageHeader>
      {anchors.map((anchor) => (
        <AnchorExcerpt key={anchorKey(anchor)} anchor={anchor} />
      ))}
      <Background question={question} />
      {question.previousAnswer && (
        <p className="or:flex or:gap-2 or:text-[13px] or:text-muted">
          <History className="or:mt-0.5 or:size-4 or:shrink-0" aria-hidden />
          <span>
            In round {question.previousAnswer.round} you answered{" "}
            <span className="or:text-fg">{previousOption ? `“${previousOption.label}”` : "this"}</span>
            {question.previousAnswer.comment && <> and wrote “{question.previousAnswer.comment}”</>}. The code changed
            since, so it's back.
          </span>
        </p>
      )}
      <div className="or:space-y-3 or:border-t or:border-line or:pt-6">
        <p className="or:font-medium">{question.question}</p>
        <OptionList
          question={question}
          selected={current?.optionId}
          onChoose={(optionId) => answer(question.id, { optionId })}
        />
        <label className="or:block or:space-y-1.5">
          <span className="or:flex or:items-center or:gap-2 or:text-xs or:text-muted">
            Comment for the author <Kbd>c</Kbd>
          </span>
          <textarea
            rows={2}
            value={current?.comment ?? ""}
            onChange={(event) => answer(question.id, { comment: event.target.value })}
            placeholder="Optional. Leave it empty when there's nothing to add."
            className="or:block or:w-full or:resize-y or:rounded-lg or:border or:border-line-strong or:bg-surface or:px-3 or:py-2 or:text-sm or:placeholder:text-subtle or:focus:border-accent or:focus:outline-none or:transition-colors"
          />
        </label>
      </div>
    </article>
  );
}
