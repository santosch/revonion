import type { Question } from "@revonion/schema";
import { History } from "lucide-react";
import { GitHubReplies, OnGitHub } from "../code/GitHubThread";
import { SnippetBlock } from "../code/SnippetBlock";
import { CodeSection } from "../primitives/CodeSection";
import { findAnswer } from "../model/answers";
import { threadOf } from "../model/github-sync";
import { needsComment } from "../model/output";
import { Kbd } from "../primitives/Kbd";
import { Markdown } from "../primitives/Markdown";
import { PageHeader } from "../primitives/Typography";
import { useShallow } from "zustand/react/shallow";
import { DraftTextarea } from "../primitives/DraftTextarea";
import { useReview } from "../state/context";
import { AnchorExcerpt } from "./AnchorExcerpt";
import { EvidenceList, FeedbackCheckView } from "./Evidence";
import { OptionList } from "./OptionList";
import { KindTag } from "./tags";

const anchorKey = (a: Question["anchors"][number]) => `${a.path}:${a.startLine}-${a.endLine}`;

/** What a question brings beyond its context: the established way, the typical code, evidence. */
function Background({ question }: { question: Question }) {
  const model = useReview((s) => s.model);
  switch (question.kind) {
    case "pattern":
    case "atypical": {
      const snippets = question.kind === "pattern" ? question.existing : question.typical;
      if (snippets.length === 0) return null;
      return (
        <CodeSection
          label={
            <p className="rv:text-xs rv:text-muted">
              {question.kind === "pattern"
                ? "How it's done elsewhere in the repository"
                : "What's typical in this repository"}
            </p>
          }
        >
          {/* A gap, not margins: code inside code keeps none of its own (see styles.css). */}
          <div className="rv:flex rv:flex-col rv:gap-4">
            {snippets.map((snippet) => (
              <SnippetBlock key={`${snippet.path}:${snippet.startLine}`} snippet={snippet} />
            ))}
          </div>
        </CodeSection>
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

/** Where the decision's comment is on GitHub, and the replies to it there. */
function DecisionOnGitHub({ question }: { question: Question }) {
  const needed = useReview((s) => needsComment(question, findAnswer(s.answers, question.id)));
  const available = useReview((s) => s.github.available);
  const sending = useReview((s) => s.github.sending);
  const key = `decision:${question.id}`;
  const { record, thread } = useReview(
    useShallow((s) => ({
      record: s.answers.github.comments.find((r) => r.key === key),
      thread: threadOf(s.answers, s.github.review, key),
    }))
  );
  if (!available || !needed) return null;
  return (
    <div className="rv:space-y-3">
      <p className="rv:flex rv:items-center rv:gap-2 rv:text-xs rv:text-muted">
        Your answer goes to the author as a comment.
        <OnGitHub
          url={record?.deleted ? undefined : record?.url}
          pending={thread?.comments[0]?.pending ?? true}
          placement={record?.placement}
          sending={sending}
        />
      </p>
      {thread && thread.comments.length > 1 && <GitHubReplies thread={thread} />}
    </div>
  );
}

/**
 * One decision for the reviewer, as a page: the facts, the code, the question, the answer. Text stays
 * in the page's column, code takes the full width, and a hairline sets off the question.
 */
export function Decision({ question }: { question: Question }) {
  const answer = useReview((s) => s.answer);
  const current = useReview((s) => findAnswer(s.answers, question.id));
  const previousOption = question.options.find((o) => o.id === question.previousAnswer?.optionId);
  // A feedback check shows the code inside the check itself.
  const anchors = question.kind === "feedback" ? [] : question.anchors;

  return (
    <article data-current-decision aria-label={question.title} className="rv:space-y-6">
      <PageHeader title={question.title} tags={<KindTag question={question} />}>
        <Markdown className="rv:text-[15px] rv:leading-relaxed">{question.context}</Markdown>
      </PageHeader>
      {anchors.map((anchor) => (
        <AnchorExcerpt key={anchorKey(anchor)} anchor={anchor} />
      ))}
      <Background question={question} />
      {question.previousAnswer && (
        <p className="rv:flex rv:gap-2 rv:text-[13px] rv:text-muted">
          <History className="rv:mt-0.5 rv:size-4 rv:shrink-0" aria-hidden />
          <span>
            In round {question.previousAnswer.round} you answered{" "}
            <span className="rv:text-fg">{previousOption ? `“${previousOption.label}”` : "this"}</span>
            {question.previousAnswer.comment && <> and wrote “{question.previousAnswer.comment}”</>}. The code changed
            since, so it's back.
          </span>
        </p>
      )}
      <div className="rv:space-y-3 rv:border-t rv:border-line rv:pt-6">
        <p className="rv:font-medium">{question.question}</p>
        <OptionList
          question={question}
          selected={current?.optionId}
          onChoose={(optionId) => answer(question.id, { optionId })}
        />
        <label className="rv:block rv:space-y-1.5">
          <span className="rv:flex rv:items-center rv:gap-2 rv:text-xs rv:text-muted">
            Comment for the author <Kbd>c</Kbd>
          </span>
          <DraftTextarea
            rows={2}
            value={current?.comment ?? ""}
            onCommit={(comment) => answer(question.id, { comment })}
            placeholder="Optional. Leave it empty when there's nothing to add."
            className="rv:block rv:w-full rv:resize-y rv:rounded-lg rv:border rv:border-line-strong rv:bg-surface rv:px-3 rv:py-2 rv:text-sm rv:transition-colors rv:placeholder:text-subtle rv:focus:border-accent rv:focus:outline-none"
          />
        </label>
        <DecisionOnGitHub question={question} />
      </div>
    </article>
  );
}
