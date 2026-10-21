import type { Question } from "@onion-review/schema";
import { History } from "lucide-react";
import { SnippetBlock } from "../code/SnippetBlock";
import { findAnswer } from "../model/answers";
import { Kbd } from "../primitives/Kbd";
import { Markdown } from "../primitives/Markdown";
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

/**
 * One decision for the reviewer: the facts, the code, the question, the answer. The only surface
 * on its page; code blocks inside are objects of their own.
 */
export function DecisionCard({ question }: { question: Question }) {
  const { answers, answer } = useReview();
  const current = findAnswer(answers, question.id);
  const previousOption = question.options.find((o) => o.id === question.previousAnswer?.optionId);
  // A feedback check shows the code inside the check itself.
  const anchors = question.kind === "feedback" ? [] : question.anchors;

  return (
    <article
      data-current-decision
      aria-label={question.title}
      className="or:rounded-xl or:border or:border-line or:bg-surface"
    >
      <div className="or:space-y-5 or:p-6">
        <div className="or:space-y-2">
          <KindTag question={question} />
          <h2 className="or:text-lg or:leading-snug or:font-semibold">{question.title}</h2>
        </div>
        <Markdown className="or:text-[14.5px] or:leading-relaxed">{question.context}</Markdown>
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
      </div>
      <div className="or:space-y-3 or:border-t or:border-line or:p-6">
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
            className="or:block or:w-full or:resize-y or:rounded-lg or:border or:border-line or:bg-canvas or:px-3 or:py-2 or:text-sm or:placeholder:text-subtle or:focus:border-accent or:focus:outline-none"
          />
        </label>
      </div>
    </article>
  );
}
