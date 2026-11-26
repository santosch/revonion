import type { ReviewEvent, ReviewVerdict } from "@revonion/schema";
import { Check, ExternalLink, FileDiff, MessageSquare, Send, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { otherThreads, reviewText, threadsNotAtCode } from "../model/github-sync";
import { commitsAfter, standing } from "../model/history";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { Fold } from "../primitives/Fold";
import { SectionTitle } from "../primitives/Typography";
import { Recheck, Reviewers } from "../review/Reviewers";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

// Submitting the review on GitHub. Its comments are there already, in the reviewer's pending
// review; submitting adds the review's own text and the verdict, and makes it visible to others.

/** The verdicts, each in its colour when picked: green, yellow, red. */
const EVENTS: { value: ReviewEvent; label: string; hint: string; icon: LucideIcon; tone: string }[] = [
  {
    value: "APPROVE",
    label: "Approve",
    hint: "It can be merged.",
    icon: Check,
    tone: "rv:bg-approve-soft rv:text-approve-text",
  },
  {
    value: "COMMENT",
    label: "Comment",
    hint: "Feedback without a verdict.",
    icon: MessageSquare,
    tone: "rv:bg-routine-soft rv:text-routine-text",
  },
  {
    value: "REQUEST_CHANGES",
    label: "Request changes",
    hint: "It needs changes before it's merged.",
    icon: FileDiff,
    tone: "rv:bg-needs-soft rv:text-needs-text",
  },
];

/** The verdicts a review can be submitted with, as GitHub records them. */
const RECORDED: Partial<Record<ReviewVerdict, ReviewEvent>> = {
  APPROVED: "APPROVE",
  CHANGES_REQUESTED: "REQUEST_CHANGES",
};

const ALREADY: Partial<Record<ReviewEvent, string>> = {
  APPROVE: "You approved this commit already.",
  REQUEST_CHANGES: "You requested changes on this commit already.",
};

export function SubmitOnGitHub() {
  const { model, answers, github, setSummary } = useReview();
  const [picked, setPicked] = useState<ReviewEvent | undefined>();
  const [state, setState] = useState<{ submitting: boolean; error?: string }>({ submitting: false });
  const { review } = github;
  const own = review !== null && review.viewer.login === model.bundle.pr.author;
  const reviewed = model.bundle.pr.headSha;
  // The verdict the reviewer gave on the commit reviewed here, if they gave one.
  const mine = review ? standing(review.history ?? [], reviewed) : null;
  const after = review ? commitsAfter(review.history ?? [], reviewed) : 0;
  const given = mine?.onReviewed ? RECORDED[mine.verdict] : undefined;
  // On one's own PR there's only commenting, whatever was picked before that was known. The
  // verdict given starts picked; a stopped review asks for changes, unless the reviewer picks otherwise.
  const event = own ? "COMMENT" : (picked ?? given ?? (answers.stop ? "REQUEST_CHANGES" : "COMMENT"));
  const pending = review?.threads.flatMap((t) => t.comments).filter((c) => c.mine && c.pending).length ?? 0;
  const text = useMemo(() => reviewText(model, answers), [model, answers]);
  // What the text says besides the reviewer's own words: the stop, comments without a place.
  const more = text !== (answers.summary?.trim() ?? "");
  // Conversations that don't show at lines of the code walked through: on a file, on code that
  // changed or no hunk shows, or in files only proven-harmless groups have.
  const elsewhere = threadsNotAtCode(model, otherThreads(answers, review)).filter((t) => !t.resolved);
  const outdated = elsewhere.filter((t) => t.outdated).length;
  const ready = review !== null && !github.sending && !state.submitting;
  // The same verdict again, with nothing to add, would only repeat it on GitHub.
  const repeat = event === given && pending === 0 && text.trim() === "";
  const something = !repeat && (pending > 0 || text.trim() !== "" || event === "APPROVE");

  const submit = () => {
    setState({ submitting: true });
    github.submit(event).then(
      () => setState({ submitting: false }),
      (error: unknown) => setState({ submitting: false, error: (error as Error).message })
    );
  };

  return (
    <>
      <section className="rv:space-y-4">
        <SectionTitle>Submit on GitHub</SectionTitle>
        {after > 0 && (
          <p className="rv:flex rv:flex-wrap rv:items-center rv:gap-x-3 rv:gap-y-2 rv:text-[13px] rv:text-muted">
            <span>{plural(after, "commit")} came in after the commit reviewed here.</span>
            <Recheck />
          </p>
        )}
        <p className="rv:text-[13px] rv:text-muted" role="status">
          {!review
            ? github.error
              ? `GitHub can't be reached: ${github.error}`
              : "Reading your review on GitHub…"
            : github.sending
              ? "Sending the latest changes to GitHub…"
              : pending > 0
                ? `${plural(pending, "comment")} wait in your pending review on GitHub. Only you see them until you submit.`
                : "Nothing waits in your pending review on GitHub."}
        </p>

        {/* One box, like one big text field: the verdict on top, the review's text, then submitting. */}
        <div className="rv:overflow-hidden rv:rounded-lg rv:border rv:border-line-strong rv:bg-surface rv:transition-colors rv:focus-within:border-accent">
          <div
            role="radiogroup"
            aria-label="Verdict"
            className="rv:grid rv:grid-cols-3 rv:gap-1.5 rv:border-b rv:border-line rv:p-1.5"
          >
            {EVENTS.map((option) => {
              const disabled = own && option.value !== "COMMENT";
              const selected = event === option.value;
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  title={disabled ? "Not on your own PR." : option.hint}
                  onClick={() => setPicked(option.value)}
                  className={cx(
                    "rv:flex rv:min-w-0 rv:items-center rv:justify-center rv:gap-2 rv:rounded-md rv:px-3 rv:py-2 rv:text-[13.5px] rv:font-medium rv:transition-colors rv:disabled:opacity-40",
                    selected ? option.tone : "rv:text-muted rv:enabled:hover:bg-sunken/70 rv:enabled:hover:text-fg"
                  )}
                >
                  <Icon className="rv:size-4 rv:shrink-0" aria-hidden />
                  <span className="rv:truncate">{option.label}</span>
                </button>
              );
            })}
          </div>
          <textarea
            rows={4}
            value={answers.summary ?? ""}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Your words on the PR as a whole. Optional."
            aria-label="The review's text"
            className="rv:block rv:w-full rv:resize-y rv:bg-transparent rv:px-4 rv:py-3 rv:text-sm rv:placeholder:text-subtle rv:focus:outline-none"
          />
          <div className="rv:flex rv:flex-wrap rv:items-center rv:justify-end rv:gap-x-4 rv:gap-y-2 rv:px-3 rv:pb-3">
            {/* What to know before submitting: a failure, a verdict given already, what the text adds, or what the verdict means. */}
            <span
              className={cx(
                "rv:min-w-0 rv:flex-1 rv:pl-1 rv:text-xs",
                state.error ? "rv:text-needs-text" : "rv:text-muted"
              )}
            >
              {state.error ??
                (repeat
                  ? `${ALREADY[event]} Comments, your words or another verdict can still go.`
                  : more
                    ? "The text also says where you stopped, and the comments GitHub has no place for in the PR's files."
                    : EVENTS.find((o) => o.value === event)?.hint)}
            </span>
            <Button
              variant="primary"
              disabled={!ready || !something}
              onClick={submit}
              icon={<Send className="rv:size-4" aria-hidden />}
            >
              {state.submitting ? "Submitting…" : "Submit review"}
            </Button>
          </div>
        </div>
      </section>

      {review && <Reviewers review={review} author={model.bundle.pr.author} />}

      {elsewhere.length > 0 && (
        <Fold
          icon={<MessageSquare className="rv:size-4 rv:shrink-0" aria-hidden />}
          summary={`${plural(elsewhere.length, "open conversation")} on GitHub not at the code shown${outdated > 0 ? `, ${outdated} of them outdated` : ""}`}
        >
          <ul className="rv:divide-y rv:divide-line">
            {elsewhere.map((thread) => {
              const first = thread.comments[0]!;
              return (
                <li
                  key={thread.id}
                  className="rv:flex rv:min-w-0 rv:items-center rv:gap-2 rv:px-4 rv:py-2.5 rv:text-[13px]"
                >
                  <Avatar who={first.author} size={18} />
                  <span className="rv:shrink-0 rv:font-mono rv:text-xs rv:text-muted">{thread.path}</span>
                  {thread.outdated && <GitHubTag>Outdated</GitHubTag>}
                  <span className="rv:min-w-0 rv:flex-1 rv:truncate">{first.body.replace(/\s+/g, " ")}</span>
                  <a
                    href={first.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open on GitHub"
                    className="rv:shrink-0 rv:text-muted rv:transition-colors rv:hover:text-accent"
                  >
                    <ExternalLink className="rv:size-3.5" aria-hidden />
                  </a>
                </li>
              );
            })}
          </ul>
        </Fold>
      )}
    </>
  );
}
