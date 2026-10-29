import { useRef, useState, type DragEvent } from "react";
import { loadDemo, loadFile, loadUrl, type LoadResult } from "./load-bundle";
import { loadReview, type ReviewSummary } from "./service";
import type { Theme } from "./theme";
import { ThemeToggle } from "./ThemeToggle";

interface Props {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  error: string | null;
  /** The reviews on this machine (when the app runs on `onion-review serve`, see `listReviews`). */
  reviews: ReviewSummary[] | "locked" | null;
  onLoaded: (result: LoadResult) => void;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const reviewKey = (review: ReviewSummary) => `${review.pr.owner}/${review.pr.repo}#${review.pr.number}`;

/** The reviews kept on this machine, newest first; each opens its latest round. */
function ReviewList({
  reviews,
  opening,
  onOpen,
}: {
  reviews: ReviewSummary[] | "locked";
  /** The review being opened, if any. */
  opening: string | null;
  onOpen: (review: ReviewSummary) => void;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">Your reviews</h2>
      {reviews === "locked" ? (
        <p className="text-[13px] text-(--orv-muted)">
          Open the link that <code className="font-mono">onion-review serve</code> printed in the terminal: it lets this
          browser use the reviews on this machine.
        </p>
      ) : reviews.length === 0 ? (
        <p className="text-[13px] text-(--orv-muted)">
          None yet. Generate one in a PR's checkout: <code className="font-mono">pnpm onion-review generate --ai</code>
        </p>
      ) : (
        <ul className="divide-y divide-(--orv-line) border-y border-(--orv-line)">
          {reviews.map((review) => (
            <li key={reviewKey(review)}>
              <button
                type="button"
                disabled={opening !== null}
                onClick={() => onOpen(review)}
                className="w-full space-y-0.5 py-3 text-left transition-colors hover:text-(--orv-accent) disabled:opacity-60"
              >
                <span className="block truncate font-medium">{review.pr.title}</span>
                <span className="block truncate text-[13px] text-(--orv-muted)">
                  {review.pr.owner}/{review.pr.repo}#{review.pr.number} · round {review.round} · {review.answered}/
                  {review.questions} decided · {when(review.generatedAt)}
                  {opening === reviewKey(review) && " · opening…"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const LAYERS = [
  ["Big picture", "Why the PR exists, and whether we should build it like this."],
  ["Architecture", "The shape of the change, and the patterns others will copy."],
  ["Details", "Risky code, atypical code and the evidence. Nothing else."],
] as const;

const button =
  "inline-flex h-9 items-center rounded-md px-3.5 text-sm font-medium transition-colors disabled:opacity-40";

/** Where a review starts: drop a bundle, pick one, load one from a URL, or try the demo. */
export function StartScreen({ theme, onThemeChange, error, reviews, onLoaded }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [opening, setOpening] = useState<string | null>(null);

  const run = (load: Promise<LoadResult>) => {
    setBusy(true);
    void load.then((result) => {
      setBusy(false);
      onLoaded(result);
    });
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) run(loadFile(file));
  };

  return (
    <div data-theme={theme} className="or-root flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 px-6 text-sm">
        <img src="/favicon.svg" alt="" className="size-5" />
        <span className="font-semibold">onion-review</span>
        <span className="ml-auto" />
        <ThemeToggle theme={theme} onChange={onThemeChange} />
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-12 px-6 pt-14 pb-20">
          <section className="space-y-4">
            <h1 className="text-[32px] leading-tight font-semibold tracking-tight">
              Review the PR, not the wall of code.
            </h1>
            <p className="text-[15px] leading-relaxed text-(--orv-muted)">
              onion-review walks you through a pull request from the outside in, one decision at a time, and only asks
              what a human needs to decide.
            </p>
            <ol className="space-y-2 pt-2">
              {LAYERS.map(([title, text], i) => (
                <li key={title} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-(--orv-accent-soft) text-xs font-semibold text-(--orv-accent)">
                    {i + 1}
                  </span>
                  <p>
                    <span className="font-medium">{title}.</span> <span className="text-(--orv-muted)">{text}</span>
                  </p>
                </li>
              ))}
            </ol>
          </section>

          {reviews && (
            <ReviewList
              reviews={reviews}
              opening={opening}
              onOpen={(review) => {
                setOpening(reviewKey(review));
                void loadReview(review.pr).then((result) => {
                  setOpening(null);
                  onLoaded(result);
                });
              }}
            />
          )}

          {error && (
            <pre className="max-h-60 overflow-auto rounded-lg bg-(--orv-needs-soft) p-4 text-[12px] whitespace-pre-wrap text-(--orv-needs-text)">
              {error}
            </pre>
          )}

          <section className="space-y-6">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`space-y-4 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                dragging ? "border-(--orv-accent) bg-(--orv-accent-soft)" : "border-(--orv-line-strong)"
              }`}
            >
              <p className="font-medium">Drop a review bundle here</p>
              <p className="text-[13px] text-(--orv-muted)">
                The <code className="font-mono">review.json</code> that{" "}
                <code className="font-mono">onion-review generate</code> writes.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(loadDemo())}
                  className={`${button} bg-(--orv-accent) text-(--orv-on-accent) hover:opacity-90`}
                >
                  Try the demo review
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => input.current?.click()}
                  className={`${button} border border-(--orv-line-strong) hover:bg-(--orv-sunken)`}
                >
                  Choose a file…
                </button>
              </div>
              <input
                ref={input}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) run(loadFile(file));
                  event.target.value = "";
                }}
              />
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (url.trim()) run(loadUrl(url.trim()));
              }}
              className="flex gap-2"
            >
              <input
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="…or load a bundle from a URL"
                aria-label="Bundle URL"
                className="h-9 min-w-0 flex-1 rounded-md border border-(--orv-line-strong) bg-transparent px-3 text-sm placeholder:text-(--orv-subtle) focus:border-(--orv-accent) focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className={`${button} border border-(--orv-line-strong) hover:bg-(--orv-sunken)`}
              >
                Load
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}
