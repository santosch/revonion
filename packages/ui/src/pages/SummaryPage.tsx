import { Check, ChevronRight, Copy, MessageSquare, OctagonX, Pencil, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { findAnswer, isAnswered, progress } from "../model/answers";
import { threadOf } from "../model/github-sync";
import { buildReviewDraft, draftToMarkdown, type ReviewComment } from "../model/output";
import { FileName } from "../code/CodeBlock";
import { OnGitHub } from "../code/GitHubThread";
import { CommentBody } from "../code/LineComments";
import { lineLabel } from "../model/line-comments";
import { SubmitOnGitHub } from "./SubmitOnGitHub";
import { Button } from "../primitives/Button";
import { Fold } from "../primitives/Fold";
import { Card, CardBody, CardHeader, CardItem } from "../primitives/Card";
import { Comment } from "../primitives/Comment";
import { Page } from "../primitives/Page";
import { Lead, PageHeader, SectionTitle } from "../primitives/Typography";
import { TriageDot } from "../review/tags";
import { useReview } from "../state/context";
import { cx, plural } from "../util";
import { Collapsible } from "../primitives/Collapsible";
import { RowButton, RowList } from "../primitives/RowList";
import { GitHubMark } from "../primitives/GitHubMark";
import { IconAction } from "../primitives/IconAction";
import { EditableText } from "../primitives/ReplyForm";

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
  const model = useReview((s) => s.model);
  const answers = useReview((s) => s.answers);
  const goToQuestion = useReview((s) => s.goToQuestion);
  const goToGroup = useReview((s) => s.goToGroup);
  const seen = useReview((s) => s.seen);
  const github = useReview((s) => s.github);
  const resume = useReview((s) => s.resume);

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
        <div className="rv:flex rv:items-start rv:gap-2.5">
          <OctagonX className="rv:mt-0.5 rv:size-4 rv:shrink-0 rv:text-needs-text" aria-hidden />
          <p className="rv:min-w-0 rv:flex-1">
            <span className="rv:font-medium">Stopped at {draft.stopped.where}.</span> {draft.stopped.note}
          </p>
          <Button size="sm" onClick={resume}>
            Resume
          </Button>
        </div>
      )}

      <section className="rv:space-y-3">
        <SectionTitle>For the author</SectionTitle>
        {draft.comments.length === 0 ? (
          <p className="rv:text-muted">Nothing to change so far.</p>
        ) : (
          // One card of comments, as they'll be on GitHub: where each goes as its header (the lines,
          // or the PR as a whole), then who writes it and where it was written.
          <Card as="ol" label="Comments for the author">
            {draft.comments.map((comment) => (
              <AuthorComment key={comment.id} comment={comment} />
            ))}
          </Card>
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
/**
 * One comment for the author, as it will be on GitHub: where it goes as its header (its file and
 * lines lead to them in the review's code; or the PR as a whole), then who writes it and the
 * decision it answers. The reviewer's own words change in place: a line comment's text, or what
 * they added to a decision's answer.
 */
function AuthorComment({ comment }: { comment: ReviewComment }) {
  const github = useReview((s) => s.github);
  const goToQuestion = useReview((s) => s.goToQuestion);
  const goToLines = useReview((s) => s.goToLines);
  const answer = useReview((s) => s.answer);
  const saveLineComment = useReview((s) => s.saveLineComment);
  const own = useReview((s) =>
    comment.questionId
      ? (findAnswer(s.answers, comment.questionId)?.comment ?? "")
      : s.answers.lineComments.find((c) => c.id === comment.id)
  );
  const [editing, setEditing] = useState(false);
  const save = (text: string) => {
    if (comment.questionId) answer(comment.questionId, { comment: text });
    else if (typeof own === "object" && own) saveLineComment({ ...own, body: text });
  };
  const text = typeof own === "string" ? own : (own?.body ?? comment.body);
  return (
    <CardItem>
      <CardHeader
        end={
          github.available ? (
            <CommentOnGitHub comment={comment} />
          ) : (
            // Without GitHub there, its lines on GitHub.
            comment.quote && (
              <IconAction href={comment.quote.url} label="The lines on GitHub">
                <GitHubMark className="rv:size-3.5" />
              </IconAction>
            )
          )
        }
      >
        {comment.quote ? (
          <button
            type="button"
            onClick={() => goToLines(comment.quote!, comment.id)}
            data-rv-tip="Show them in the review's code"
            className="rv:flex rv:min-w-0 rv:items-baseline rv:gap-2 rv:text-left rv:transition-colors rv:hover:text-accent"
          >
            <FileName path={comment.quote.path} />
            <span className="rv:shrink-0 rv:text-xs rv:text-muted">
              {lineLabel(comment.quote.side, comment.quote.startLine, comment.quote.endLine)}
            </span>
          </button>
        ) : (
          <>
            <MessageSquare className="rv:size-4 rv:shrink-0 rv:text-muted" aria-hidden />
            <span className="rv:text-muted">On the PR as a whole</span>
          </>
        )}
      </CardHeader>
      <CardBody>
        <Comment
          author={github.review?.viewer}
          name="You"
          context={
            // The decision it answers.
            comment.questionId &&
            comment.title && (
              <button
                type="button"
                onClick={() => goToQuestion(comment.questionId!)}
                data-rv-tip="Go to the decision"
                className="rv:min-w-0 rv:truncate rv:transition-colors rv:hover:text-accent"
              >
                on “{comment.title}”
              </button>
            )
          }
          actions={
            !editing && (
              <IconAction
                label={comment.questionId ? (text ? "Edit your words" : "Add your words") : "Edit"}
                onClick={() => setEditing(true)}
                reveal
              >
                <Pencil className="rv:size-3.5" aria-hidden />
              </IconAction>
            )
          }
        >
          <EditableText
            editing={editing}
            text={text}
            placeholder={
              comment.questionId
                ? "Your words, under the decision's answer. Ctrl+Enter saves."
                : "Your comment. Ctrl+Enter saves."
            }
            onSave={save}
            onClose={() => setEditing(false)}
          >
            <CommentBody
              body={comment.body}
              original={comment.quote?.code ? comment.quote.code.split("\n") : undefined}
            />
          </EditableText>
        </Comment>
      </CardBody>
    </CardItem>
  );
}

function CommentOnGitHub({ comment }: { comment: ReviewComment }) {
  const answers = useReview((s) => s.answers);
  const github = useReview((s) => s.github);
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
      <div>
        <button
          type="button"
          onClick={() => setPreview((p) => !p)}
          aria-expanded={preview}
          className="rv:flex rv:items-center rv:gap-1.5 rv:text-[13px] rv:text-muted rv:transition-colors rv:hover:text-fg"
        >
          <ChevronRight className={cx("rv:size-4 rv:transition-transform", preview && "rv:rotate-90")} aria-hidden />
          Preview the comment
        </button>
        <Collapsible open={preview} className="rv:pt-4">
          <pre className="rv:max-h-[60vh] rv:overflow-auto rv:rounded-lg rv:bg-sunken rv:p-4 rv:font-mono rv:text-[12px] rv:whitespace-pre-wrap">
            {markdown}
          </pre>
        </Collapsible>
      </div>
    </section>
  );
}

/** How the review was made: the model, and what its runs cost as the runtime estimated it. */
function GeneratedBy() {
  const model = useReview((s) => s.model);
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
