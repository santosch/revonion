import { Check, ChevronRight, Copy, ExternalLink, OctagonX, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { findAnswer, isAnswered, progress } from "../model/answers";
import { threadOf } from "../model/github-sync";
import { buildReviewDraft, draftToMarkdown, type ReviewComment } from "../model/output";
import { OnGitHub } from "../code/GitHubThread";
import { CommentBody } from "../code/LineComments";
import { SubmitOnGitHub } from "./SubmitOnGitHub";
import { Button } from "../primitives/Button";
import { Fold } from "../primitives/Fold";
import { Markdown } from "../primitives/Markdown";
import { Page } from "../primitives/Page";
import { Lead, PageHeader, SectionTitle } from "../primitives/Typography";
import { TriageDot } from "../review/tags";
import { useReview } from "../state/context";
import { cx, plural } from "../util";
import { RowButton, RowList } from "../primitives/RowList";

function Stat({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <div className="rv:space-y-0.5">
      <p className="rv:text-[22px] rv:font-semibold rv:tabular-nums">
        {value}
        <span className="rv:text-[15px] rv:font-normal rv:text-subtle"> / {total}</span>
      </p>
      <p className="rv:text-[13px] rv:text-muted">{label}</p>
    </div>
  );
}

/** The end of the review: what goes to the author, what's still open, and how to send it. */
export function SummaryPage() {
  const { model, answers, goToQuestion, goToGroup, seen, github, resume } = useReview();
  const counts = progress(model, answers, (id) => seen(id) !== undefined);
  const draft = buildReviewDraft(model, answers);
  const markdown = draftToMarkdown(model, draft);
  const open = model.bundle.questions.filter((q) => !isAnswered(findAnswer(answers, q.id)));
  const unseen = model.groups.filter((g) => !seen(g.id));

  return (
    <Page>
      <PageHeader title="Your review">
        <Lead>
          {draft.comments.length === 0
            ? "Nothing goes back to the author yet."
            : `${plural(draft.comments.length, "comment")} for the author.`}
        </Lead>
      </PageHeader>

      <div className="rv:flex rv:flex-wrap rv:gap-x-12 rv:gap-y-4 rv:border-y rv:border-line rv:py-5">
        <Stat label="decisions made" value={counts.questions.answered} total={counts.questions.total} />
        <Stat label="groups seen" value={counts.groups.visited} total={counts.groups.total} />
      </div>

      {draft.stopped && (
        <p className="rv:flex rv:gap-2.5">
          <OctagonX className="rv:mt-0.5 rv:size-4 rv:shrink-0 rv:text-needs-text" aria-hidden />
          <span>
            <span className="rv:font-medium">Stopped at {draft.stopped.where}.</span> {draft.stopped.note}{" "}
            <button
              type="button"
              onClick={resume}
              className="rv:text-accent rv:underline-offset-2 rv:transition-colors rv:hover:underline"
            >
              Resume the review
            </button>
          </span>
        </p>
      )}

      <section className="rv:space-y-3">
        <SectionTitle>For the author</SectionTitle>
        {draft.comments.length === 0 ? (
          <p className="rv:text-muted">Nothing to change so far.</p>
        ) : (
          <ol className="rv:divide-y rv:divide-line rv:border-y rv:border-line">
            {draft.comments.map((comment) => (
              <li key={comment.id} className="rv:space-y-1.5 rv:py-4">
                <div className="rv:flex rv:flex-wrap rv:items-baseline rv:gap-x-3">
                  {comment.questionId && comment.title ? (
                    <button
                      type="button"
                      onClick={() => goToQuestion(comment.questionId!)}
                      className="rv:font-medium rv:transition-colors rv:hover:text-accent"
                    >
                      {comment.title}
                    </button>
                  ) : (
                    <span className="rv:font-medium">Comment on the code</span>
                  )}
                  {github.available && <CommentOnGitHub comment={comment} />}
                  {comment.quote && (
                    <a
                      href={comment.quote.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rv:inline-flex rv:items-center rv:gap-1 rv:font-mono rv:text-xs rv:text-accent rv:transition-colors rv:hover:underline"
                    >
                      {comment.quote.path}:{comment.quote.startLine}
                      {comment.quote.endLine !== comment.quote.startLine && `–${comment.quote.endLine}`}
                      <ExternalLink className="rv:size-3" aria-hidden />
                    </a>
                  )}
                </div>
                {comment.questionId ? (
                  <Markdown className="rv:text-[14px] rv:text-muted">{comment.body}</Markdown>
                ) : (
                  <CommentBody
                    body={comment.body}
                    original={comment.quote?.code ? comment.quote.code.split("\n") : undefined}
                  />
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {(open.length > 0 || unseen.length > 0) && (
        <Fold
          className="rv:text-fg"
          icon={<TriangleAlert className="rv:size-4 rv:shrink-0 rv:text-routine-text" aria-hidden />}
          summary={[
            open.length > 0 && `${plural(open.length, "decision")} still open`,
            unseen.length > 0 && `${plural(unseen.length, "group")} not seen yet`,
          ]
            .filter(Boolean)
            .join(", ")}
        >
          <RowList inCard>
            {open.map((q) => (
              <RowButton key={q.id} onClick={() => goToQuestion(q.id)}>
                {q.title}
              </RowButton>
            ))}
            {unseen.map((g) => (
              <RowButton key={g.id} onClick={() => goToGroup(g.id)}>
                <TriageDot triage={g.triage} /> {g.title}{" "}
                <span className="rv:text-[13px] rv:text-muted">not seen yet</span>
              </RowButton>
            ))}
          </RowList>
        </Fold>
      )}

      {github.available ? <SubmitOnGitHub /> : <CopyAsComment markdown={markdown} />}
      <GeneratedBy />
    </Page>
  );
}

/** Where one of the review's comments is on GitHub. */
function CommentOnGitHub({ comment }: { comment: ReviewComment }) {
  const { answers, github } = useReview();
  const key = comment.questionId ? `decision:${comment.questionId}` : `line:${comment.id}`;
  const record = answers.github.comments.find((r) => r.key === key);
  const thread = threadOf(answers, github.review, key);
  return (
    <OnGitHub
      url={record?.deleted ? undefined : record?.url}
      pending={thread?.comments[0]?.pending ?? true}
      placement={record?.placement}
      sending={github.sending}
    />
  );
}

/** Without GitHub (a review opened from a file): the review as one comment to paste. */
function CopyAsComment({ markdown }: { markdown: string }) {
  const [copied, setCopied] = useState<"copied" | "failed" | null>(null);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <section className="rv:space-y-4">
      <SectionTitle>Send it</SectionTitle>
      <p className="rv:text-[13px] rv:text-muted">
        This review isn't connected to GitHub. Opened in the Revonion app, it goes there as you write it.
      </p>
      <Button
        variant="primary"
        onClick={() => {
          // Without clipboard access (e.g. a page opened from disk), say so: the preview below can be copied by hand.
          const copy = navigator.clipboard?.writeText(markdown) ?? Promise.reject(new Error("no clipboard"));
          copy.then(
            () => setCopied("copied"),
            () => {
              setCopied("failed");
              setPreview(true);
            }
          );
        }}
        icon={
          copied === "copied" ? <Check className="rv:size-4" aria-hidden /> : <Copy className="rv:size-4" aria-hidden />
        }
      >
        {copied === "copied"
          ? "Copied"
          : copied === "failed"
            ? "Couldn't copy, see the preview"
            : "Copy as one comment"}
      </Button>
      <button
        type="button"
        onClick={() => setPreview((p) => !p)}
        aria-expanded={preview}
        className="rv:flex rv:items-center rv:gap-1.5 rv:text-[13px] rv:text-muted rv:transition-colors rv:hover:text-fg"
      >
        <ChevronRight className={cx("rv:size-4 rv:transition-transform", preview && "rv:rotate-90")} aria-hidden />
        Preview the comment
      </button>
      {preview && (
        <pre className="rv:max-h-[60vh] rv:overflow-auto rv:rounded-lg rv:bg-sunken rv:p-4 rv:font-mono rv:text-[12px] rv:whitespace-pre-wrap">
          {markdown}
        </pre>
      )}
    </section>
  );
}

/** How the review was made: the model, and what its runs cost as the runtime estimated it. */
function GeneratedBy() {
  const { model } = useReview();
  const { generator } = model.bundle;
  const cost = generator.runs.reduce((sum, run) => sum + run.costUsd, 0);
  return (
    <p className="rv:text-[12px] rv:text-subtle">
      {generator.model
        ? `Explained by ${generator.model}${generator.runtime === "claude-code" ? " via Claude Code" : ""}`
        : generator.runs.length > 0
          ? "Sorted without AI (the AI analysis failed)"
          : "Sorted without AI"}
      {generator.runs.length > 0 &&
        ` · about $${cost.toFixed(2)} in ${plural(generator.runs.length, "model run")} (estimated)`}
      {` · Revonion ${generator.version}`}
    </p>
  );
}
