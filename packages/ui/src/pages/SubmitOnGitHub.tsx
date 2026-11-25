import type { ReviewEvent, ReviewVerdict } from "@revonion/schema";
import { Check, ExternalLink, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { otherThreads, reviewText, threadsNotAtCode } from "../model/github-sync";
import { commitsAfter, standing } from "../model/history";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { SectionTitle } from "../primitives/Typography";
import { Recheck, Reviewers, YourVerdict } from "../review/Reviewers";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

// Submitting the review on GitHub. Its comments are there already, in the reviewer's pending
// review; submitting adds the review's own text and the verdict, and makes it visible to others.

const EVENTS: { value: ReviewEvent; label: string; hint: string }[] = [
  { value: "COMMENT", label: "Comment", hint: "Feedback without a verdict." },
  { value: "APPROVE", label: "Approve", hint: "It can be merged." },
  { value: "REQUEST_CHANGES", label: "Request changes", hint: "It needs changes before it's merged." },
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
        {review && <YourVerdict review={review} reviewed={reviewed} />}
        {/* Commits that came in since, where the verdict doesn't say so already. */}
        {after > 0 && !(mine?.onReviewed && mine.commitsSince > 0) && (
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

        <label className="rv:block rv:space-y-1.5">
          <span className="rv:text-xs rv:text-muted">The review's text</span>
          <textarea
            rows={3}
            value={answers.summary ?? ""}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Your words on the PR as a whole. Optional."
            className="rv:block rv:w-full rv:resize-y rv:rounded-lg rv:border rv:border-line-strong rv:bg-surface rv:px-3 rv:py-2 rv:text-sm rv:transition-colors rv:placeholder:text-subtle rv:focus:border-accent rv:focus:outline-none"
          />
          {more && (
            <span className="rv:block rv:text-xs rv:text-muted">
              The text also says where you stopped, and the comments GitHub has no place for in the PR's files.
            </span>
          )}
        </label>

        <div role="radiogroup" aria-label="Verdict" className="rv:space-y-1.5">
          {EVENTS.map((option) => {
            const disabled = own && option.value !== "COMMENT";
            const selected = event === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                onClick={() => setPicked(option.value)}
                className={cx(
                  "rv:flex rv:w-full rv:items-start rv:gap-3 rv:rounded-lg rv:border rv:px-3.5 rv:py-2.5 rv:text-left rv:transition-colors rv:disabled:opacity-45",
                  selected
                    ? "rv:border-accent rv:bg-accent-soft"
                    : "rv:border-line rv:enabled:hover:border-line-strong rv:enabled:hover:bg-sunken/60"
                )}
              >
                <span className="rv:min-w-0 rv:flex-1">
                  <span className="rv:block">{option.label}</span>
                  <span className="rv:block rv:text-[13px] rv:text-muted">
                    {disabled ? "Not on your own PR." : option.hint}
                  </span>
                </span>
                {selected && <Check className="rv:mt-0.5 rv:size-4 rv:shrink-0 rv:text-accent" aria-hidden />}
              </button>
            );
          })}
        </div>

        <div className="rv:flex rv:flex-wrap rv:items-center rv:gap-3">
          <Button
            variant="primary"
            disabled={!ready || !something}
            onClick={submit}
            icon={<Send className="rv:size-4" aria-hidden />}
          >
            {state.submitting ? "Submitting…" : "Submit review"}
          </Button>
          {state.error && <span className="rv:text-[13px] rv:text-needs-text">{state.error}</span>}
          {repeat && !state.error && (
            <span className="rv:text-[13px] rv:text-muted">
              {ALREADY[event]} Comments, your words or another verdict can still go.
            </span>
          )}
        </div>
      </section>

      {review && <Reviewers review={review} author={model.bundle.pr.author} />}

      {elsewhere.length > 0 && (
        <section className="rv:space-y-3">
          <SectionTitle>Other conversations on GitHub</SectionTitle>
          <p className="rv:text-[13px] rv:text-muted">
            Open conversations that aren't on lines of the reviewed code: on a file as a whole, or on code that changed
            since.
          </p>
          <ul className="rv:divide-y rv:divide-line rv:border-y rv:border-line">
            {elsewhere.map((thread) => {
              const first = thread.comments[0]!;
              return (
                <li
                  key={thread.id}
                  data-rv-id={first.id}
                  className="rv:flex rv:min-w-0 rv:items-center rv:gap-2 rv:py-2.5 rv:text-[13px]"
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
        </section>
      )}
    </>
  );
}
