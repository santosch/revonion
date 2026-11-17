import type { ReviewEvent } from "@revonion/schema";
import { Check, ExternalLink, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { otherThreads, reviewText } from "../model/github-sync";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { SectionTitle } from "../primitives/Typography";
import { useReview } from "../state/context";
import { ago, when } from "../time";
import { cx, plural } from "../util";

// Submitting the review on GitHub. Its comments are there already, in the reviewer's pending
// review; submitting adds the review's own text and the verdict, and makes it visible to others.

const EVENTS: { value: ReviewEvent; label: string; hint: string }[] = [
  { value: "COMMENT", label: "Comment", hint: "Feedback without a verdict." },
  { value: "APPROVE", label: "Approve", hint: "It can be merged." },
  { value: "REQUEST_CHANGES", label: "Request changes", hint: "It needs changes before it's merged." },
];

const VERDICT: Record<ReviewEvent, string> = {
  COMMENT: "with comments",
  APPROVE: "approving it",
  REQUEST_CHANGES: "asking for changes",
};

export function SubmitOnGitHub() {
  const { model, answers, github, setSummary } = useReview();
  const [picked, setPicked] = useState<ReviewEvent | undefined>();
  const [state, setState] = useState<{ submitting: boolean; error?: string }>({ submitting: false });
  const { review } = github;
  const own = review !== null && review.viewer.login === model.bundle.pr.author;
  // On one's own PR there's only commenting, whatever was picked before that was known.
  // A stopped review asks for changes, unless the reviewer picks otherwise.
  const event = own ? "COMMENT" : (picked ?? (answers.stop ? "REQUEST_CHANGES" : "COMMENT"));
  const pending = review?.threads.flatMap((t) => t.comments).filter((c) => c.mine && c.pending).length ?? 0;
  const text = useMemo(() => reviewText(model, answers), [model, answers]);
  // What the text says besides the reviewer's own words: the stop, comments without a place.
  const more = text !== (answers.summary?.trim() ?? "");
  const last = answers.github.submitted.at(-1);
  // Conversations that don't show at lines of the reviewed code: on a file, or on code that changed.
  const elsewhere = otherThreads(answers, review).filter((t) => !t.resolved && (t.at === null || t.at === "file"));
  const ready = review !== null && !github.sending && !state.submitting;
  const something = pending > 0 || text.trim() !== "" || event === "APPROVE";

  const submit = () => {
    setState({ submitting: true });
    github.submit(event).then(
      () => setState({ submitting: false }),
      (error: unknown) => setState({ submitting: false, error: (error as Error).message })
    );
  };

  return (
    <>
      <section className="or:space-y-4">
        <SectionTitle>Submit on GitHub</SectionTitle>
        <p className="or:text-[13px] or:text-muted" role="status">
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

        <label className="or:block or:space-y-1.5">
          <span className="or:text-xs or:text-muted">The review's text</span>
          <textarea
            rows={3}
            value={answers.summary ?? ""}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Your words on the PR as a whole. Optional."
            className="or:block or:w-full or:resize-y or:rounded-lg or:border or:border-line-strong or:bg-surface or:px-3 or:py-2 or:text-sm or:transition-colors or:placeholder:text-subtle or:focus:border-accent or:focus:outline-none"
          />
          {more && (
            <span className="or:block or:text-xs or:text-muted">
              The text also says where you stopped, and the comments GitHub has no place for in the PR's files.
            </span>
          )}
        </label>

        <div role="radiogroup" aria-label="Verdict" className="or:space-y-1.5">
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
                  "or:flex or:w-full or:items-start or:gap-3 or:rounded-lg or:border or:px-3.5 or:py-2.5 or:text-left or:transition-colors or:disabled:opacity-45",
                  selected
                    ? "or:border-accent or:bg-accent-soft"
                    : "or:border-line or:enabled:hover:border-line-strong or:enabled:hover:bg-sunken/60"
                )}
              >
                <span className="or:min-w-0 or:flex-1">
                  <span className="or:block">{option.label}</span>
                  <span className="or:block or:text-[13px] or:text-muted">
                    {disabled ? "Not on your own PR." : option.hint}
                  </span>
                </span>
                {selected && <Check className="or:mt-0.5 or:size-4 or:shrink-0 or:text-accent" aria-hidden />}
              </button>
            );
          })}
        </div>

        <div className="or:flex or:flex-wrap or:items-center or:gap-3">
          <Button
            variant="primary"
            disabled={!ready || !something}
            onClick={submit}
            icon={<Send className="or:size-4" aria-hidden />}
          >
            {state.submitting ? "Submitting…" : "Submit review"}
          </Button>
          {state.error && <span className="or:text-[13px] or:text-needs-text">{state.error}</span>}
          {last && !state.error && (
            <span className="or:text-[13px] or:text-muted">
              Submitted <span title={when(last.at)}>{ago(last.at)}</span>, {VERDICT[last.event]}.{" "}
              <a
                href={last.url}
                target="_blank"
                rel="noreferrer"
                className="or:inline-flex or:items-center or:gap-1 or:text-accent or:hover:underline"
              >
                On GitHub
                <ExternalLink className="or:size-3" aria-hidden />
              </a>
            </span>
          )}
        </div>
      </section>

      {elsewhere.length > 0 && (
        <section className="or:space-y-3">
          <SectionTitle>Other conversations on GitHub</SectionTitle>
          <p className="or:text-[13px] or:text-muted">
            Open conversations that aren't on lines of the reviewed code: on a file as a whole, or on code that changed
            since.
          </p>
          <ul className="or:divide-y or:divide-line or:border-y or:border-line">
            {elsewhere.map((thread) => {
              const first = thread.comments[0]!;
              return (
                <li key={thread.id} className="or:flex or:min-w-0 or:items-center or:gap-2 or:py-2.5 or:text-[13px]">
                  <Avatar who={first.author} size={18} />
                  <span className="or:shrink-0 or:font-mono or:text-xs or:text-muted">{thread.path}</span>
                  {thread.outdated && <GitHubTag>Outdated</GitHubTag>}
                  <span className="or:min-w-0 or:flex-1 or:truncate">{first.body.replace(/\s+/g, " ")}</span>
                  <a
                    href={first.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open on GitHub"
                    className="or:shrink-0 or:text-muted or:transition-colors or:hover:text-accent"
                  >
                    <ExternalLink className="or:size-3.5" aria-hidden />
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
