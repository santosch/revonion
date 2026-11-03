import { Check, ChevronRight, Copy, Download, ExternalLink, OctagonX } from "lucide-react";
import { useEffect, useState } from "react";
import { findAnswer, isAnswered, layerStatus, progress } from "../model/answers";
import { buildReviewDraft, draftToGitHubReview, draftToMarkdown } from "../model/output";
import { LAYERS } from "../model/review-model";
import { CommentBody } from "../code/LineComments";
import { Button } from "../primitives/Button";
import { Markdown } from "../primitives/Markdown";
import { Page } from "../primitives/Page";
import { Lead, PageHeader, SectionTitle } from "../primitives/Typography";
import { TriageDot } from "../review/tags";
import { useReview } from "../state/context";
import { cx, plural } from "../util";
import { RowButton, RowList } from "../primitives/RowList";

function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function Stat({ label, value, total }: { label: string; value: number; total: number }) {
  return (
    <div className="or:space-y-0.5">
      <p className="or:text-[22px] or:font-semibold or:tabular-nums">
        {value}
        <span className="or:text-[15px] or:font-normal or:text-subtle"> / {total}</span>
      </p>
      <p className="or:text-[13px] or:text-muted">{label}</p>
    </div>
  );
}

/** The end of the review: what goes to the author, what's still open, and how to send it. */
export function SummaryPage() {
  const { model, answers, goToQuestion, goToGroup, seen } = useReview();
  const [copied, setCopied] = useState<"copied" | "failed" | null>(null);
  const [preview, setPreview] = useState(false);
  const counts = progress(model, answers, (id) => seen(id) !== undefined);
  const draft = buildReviewDraft(model, answers);
  const markdown = draftToMarkdown(model, draft);
  const { pr, round } = model.bundle;
  const open = model.bundle.questions.filter((q) => !isAnswered(findAnswer(answers, q.id)));
  const unseen = model.groups.filter((g) => !seen(g.id));

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <Page>
      <PageHeader title="Your review">
        <Lead>
          {draft.comments.length === 0
            ? "Nothing goes back to the author yet."
            : `${plural(draft.comments.length, "comment")} for the author.`}
        </Lead>
      </PageHeader>

      <div className="or:flex or:flex-wrap or:gap-x-12 or:gap-y-4 or:border-y or:border-line or:py-5">
        <Stat label="decisions made" value={counts.questions.answered} total={counts.questions.total} />
        <Stat label="groups seen" value={counts.groups.visited} total={counts.groups.total} />
        <Stat
          label="layers finished"
          value={LAYERS.filter((l) => layerStatus(answers, l)?.state === "done").length}
          total={LAYERS.length}
        />
      </div>

      {draft.stopped && (
        <p className="or:flex or:gap-2.5">
          <OctagonX className="or:mt-0.5 or:size-4 or:shrink-0 or:text-needs-text" aria-hidden />
          <span>
            <span className="or:font-medium">Stopped at {draft.stopped.layer.toLowerCase()}.</span> {draft.stopped.note}
          </span>
        </p>
      )}

      <section className="or:space-y-3">
        <SectionTitle>For the author</SectionTitle>
        {draft.comments.length === 0 ? (
          <p className="or:text-muted">Nothing to change so far.</p>
        ) : (
          <ol className="or:divide-y or:divide-line or:border-y or:border-line">
            {draft.comments.map((comment) => (
              <li key={comment.id} className="or:space-y-1.5 or:py-4">
                <div className="or:flex or:flex-wrap or:items-baseline or:gap-x-3">
                  {comment.questionId && comment.title ? (
                    <button
                      type="button"
                      onClick={() => goToQuestion(comment.questionId!)}
                      className="or:font-medium or:transition-colors or:hover:text-accent"
                    >
                      {comment.title}
                    </button>
                  ) : (
                    <span className="or:font-medium">Comment on the code</span>
                  )}
                  {comment.quote && (
                    <a
                      href={comment.quote.url}
                      target="_blank"
                      rel="noreferrer"
                      className="or:inline-flex or:items-center or:gap-1 or:font-mono or:text-xs or:text-accent or:transition-colors or:hover:underline"
                    >
                      {comment.quote.path}:{comment.quote.startLine}
                      {comment.quote.endLine !== comment.quote.startLine && `–${comment.quote.endLine}`}
                      <ExternalLink className="or:size-3" aria-hidden />
                    </a>
                  )}
                </div>
                {comment.questionId ? (
                  <Markdown className="or:text-[14px] or:text-muted">{comment.body}</Markdown>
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
        <section className="or:space-y-3">
          <SectionTitle>Still open</SectionTitle>
          <RowList>
            {open.map((q) => (
              <RowButton key={q.id} onClick={() => goToQuestion(q.id)}>
                {q.title}
              </RowButton>
            ))}
            {unseen.map((g) => (
              <RowButton key={g.id} onClick={() => goToGroup(g.id, "details")}>
                <TriageDot triage={g.triage} /> {g.title}{" "}
                <span className="or:text-[13px] or:text-muted">not seen yet</span>
              </RowButton>
            ))}
          </RowList>
        </section>
      )}

      <section className="or:space-y-4">
        <SectionTitle>Send it</SectionTitle>
        <div className="or:flex or:flex-wrap or:gap-2">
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
              copied === "copied" ? (
                <Check className="or:size-4" aria-hidden />
              ) : (
                <Copy className="or:size-4" aria-hidden />
              )
            }
          >
            {copied === "copied"
              ? "Copied"
              : copied === "failed"
                ? "Couldn't copy, see the preview"
                : "Copy as one comment"}
          </Button>
          <Button
            onClick={() =>
              download(
                `review-${pr.repo}-${pr.number}-round-${round.number}.json`,
                JSON.stringify(draftToGitHubReview(model, draft), null, 2)
              )
            }
            icon={<Download className="or:size-4" aria-hidden />}
          >
            GitHub review with inline comments
          </Button>
          <Button
            variant="quiet"
            onClick={() =>
              download(`answers-${pr.repo}-${pr.number}-round-${round.number}.json`, JSON.stringify(answers, null, 2))
            }
          >
            answers.json
          </Button>
        </div>
        <p className="or:text-[13px] or:text-muted">
          The GitHub review file has each comment on its lines, in the shape GitHub's API expects.
        </p>
        <button
          type="button"
          onClick={() => setPreview((p) => !p)}
          aria-expanded={preview}
          className="or:flex or:items-center or:gap-1.5 or:text-[13px] or:text-muted or:transition-colors or:hover:text-fg"
        >
          <ChevronRight className={cx("or:size-4 or:transition-transform", preview && "or:rotate-90")} aria-hidden />
          Preview the comment
        </button>
        {preview && (
          <pre className="or:max-h-[60vh] or:overflow-auto or:rounded-lg or:bg-sunken or:p-4 or:font-mono or:text-[12px] or:whitespace-pre-wrap">
            {markdown}
          </pre>
        )}
      </section>
      <GeneratedBy />
    </Page>
  );
}

/** How the review was made: the model, and what its runs cost as the runtime estimated it. */
function GeneratedBy() {
  const { model } = useReview();
  const { generator } = model.bundle;
  const cost = generator.runs.reduce((sum, run) => sum + run.costUsd, 0);
  return (
    <p className="or:text-[12px] or:text-subtle">
      {generator.model
        ? `Explained by ${generator.model}${generator.runtime === "claude-code" ? " via Claude Code" : ""}`
        : generator.runs.length > 0
          ? "Sorted without AI (the AI analysis failed)"
          : "Sorted without AI"}
      {generator.runs.length > 0 &&
        ` · about $${cost.toFixed(2)} in ${plural(generator.runs.length, "model run")} (estimated)`}
      {` · onion-review ${generator.version}`}
    </p>
  );
}
