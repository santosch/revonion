import type { Generation, PrRef } from "@revonion/schema";
import { ChevronRight, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { rowView, type DashboardRow } from "../dashboard";
import { button, iconButton } from "../styles";
import { Avatar, Collapsible, PrSignals, PrStateTag, Reviewers, ago, when } from "@revonion/ui";

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeStyle: "medium" });

const WHERE: Record<Generation["runner"], string> = {
  "local": "on this machine",
  "github-actions": "in GitHub Actions",
};

const STATE_SPOKEN: Record<Generation["state"], string> = {
  running: "Generating.",
  done: "Generated.",
  failed: "Generating failed.",
  cancelled: "Generating was cancelled.",
};

const GENERATE = { "generate": "Generate", "new-round": "New round", "retry": "Try again" } as const;

/** Where generating stands, in one line, with the toggle for its log. */
function GenerationStatus({
  generation,
  showLog,
  onToggleLog,
}: {
  generation: Generation;
  showLog: boolean;
  onToggleLog: () => void;
}) {
  const last = generation.log.at(-1)?.message;
  return (
    <p className="flex min-w-0 flex-1 items-center gap-1.5">
      {generation.state === "running" ? (
        <>
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-(--rv-accent)" aria-hidden />
          <span className="truncate text-(--rv-muted)">
            Generating {WHERE[generation.runner]}
            {last ? `: ${last}` : "…"}
          </span>
        </>
      ) : generation.state === "cancelled" ? (
        <span className="truncate text-(--rv-muted)">Generating was cancelled.</span>
      ) : (
        <span className="truncate text-(--rv-needs-text)">Generating failed.</span>
      )}
      {generation.log.length > 0 && (
        <button
          type="button"
          onClick={onToggleLog}
          aria-expanded={showLog}
          aria-label={showLog ? "Hide the log" : "Show the log"}
          data-rv-tip={showLog ? "Hide the log" : "Show the log"}
          className={`${iconButton} shrink-0`}
        >
          <ChevronRight
            className={`size-3.5 transition-transform duration-200 ${showLog ? "rotate-90" : ""}`}
            aria-hidden
          />
        </button>
      )}
    </p>
  );
}

/** A generation's log, under the PR across its whole width. */
function GenerationLog({ generation }: { generation: Generation }) {
  return (
    <pre className="max-h-48 overflow-auto rounded-md bg-(--rv-sunken) px-3 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-(--rv-muted)">
      {generation.log.map((line) => (
        <span key={`${line.at}${line.message}`} className={line.error ? "block text-(--rv-needs-text)" : "block"}>
          {`${time(line.at)}  ${line.message}`}
        </span>
      ))}
    </pre>
  );
}

/** Where the review on this machine stands, or that there is none. */
function ReviewStatus({ row }: { row: DashboardRow }) {
  const { review } = row;
  if (!review) return <span className="text-(--rv-subtle)">No review yet</span>;
  return (
    <span className="min-w-0 truncate text-(--rv-muted)" data-rv-tip={`Generated ${when(review.generatedAt)}`}>
      Review round {review.round} · {review.answered}/{review.questions} decided ·{" "}
      {row.newCommits ? (
        <span className="text-(--rv-routine-text)">new commits since</span>
      ) : row.listing ? (
        <span className="text-(--rv-approve-text)">up to date</span>
      ) : (
        ago(review.generatedAt)
      )}
    </span>
  );
}

interface Props {
  row: DashboardRow;
  /** This row's review is being opened. */
  opening: boolean;
  /** Some review is being opened. */
  busy: boolean;
  onOpen: (pr: PrRef) => void;
  /** `newRound`: only a round the newest one doesn't cover (the server checks the PR's head). */
  onGenerate: (pr: PrRef, newRound: boolean) => void;
  onCancel: (generation: Generation) => void;
}

/** One PR: who and what, its state on GitHub, its reviewers, where its review stands, what to do. */
export function PrRow({ row, opening, busy, onOpen, onGenerate, onCancel }: Props) {
  const { pr, listing, review } = row;
  const view = rowView(row);
  const title = listing?.title ?? review?.pr.title ?? row.key;
  const url = listing?.url ?? review?.pr.url;
  const author = listing?.author ?? (review ? { login: review.pr.author, avatarUrl: "" } : undefined);
  const draft = listing?.isDraft ?? review?.pr.isDraft;
  const [showLog, setShowLog] = useState(false);

  // Two places, the same in every row: opening the review, then making one (or a new round).
  const actions = (
    <div className="grid shrink-0 grid-cols-[4.75rem_6.5rem] items-center gap-2">
      <span className="flex">
        {review && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpen(pr)}
            aria-label={`Open the review of ${row.key}`}
            className={`${button("primary", "sm")} w-full justify-center`}
          >
            {opening ? "Opening…" : "Open"}
          </button>
        )}
      </span>
      <span className="flex">
        {view.generating && view.generation ? (
          <button
            type="button"
            onClick={() => onCancel(view.generation!)}
            aria-label={`Cancel generating ${row.key}`}
            className={`${button("secondary", "sm")} w-full justify-center`}
          >
            Cancel
          </button>
        ) : (
          view.generate && (
            <button
              type="button"
              onClick={() => onGenerate(pr, view.generate === "new-round")}
              aria-label={`${GENERATE[view.generate]}: ${row.key}`}
              className={`${button("secondary", "sm")} w-full justify-center`}
            >
              {GENERATE[view.generate]}
            </button>
          )
        )}
      </span>
    </div>
  );

  return (
    <li className="flex items-start gap-3.5 py-4">
      {author ? <Avatar who={author} size={32} /> : <span className="size-8 shrink-0" />}
      <div className="min-w-0 flex-1 space-y-1.5">
        {/* Title, its state on GitHub and what to do, centred on one line. */}
        <div className="flex min-h-8 min-w-0 items-center gap-2">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 truncate font-medium transition-colors hover:text-(--rv-accent)"
          >
            {title}
          </a>
          <PrStateTag state={listing?.state} draft={draft} />
          <span className="ml-auto" />
          {listing && <PrSignals listing={listing} aligned />}
          {actions}
        </div>
        <p className="truncate text-[13px] text-(--rv-muted)">
          {row.key}
          {author && ` · ${author.login}`}
          {listing && (
            <>
              {" · "}
              {listing.changedFiles} {listing.changedFiles === 1 ? "file" : "files"}{" "}
              <span className="font-mono text-[12px] text-(--rv-add)">+{listing.additions}</span>{" "}
              <span className="font-mono text-[12px] text-(--rv-del)">−{listing.deletions}</span>
              {listing.reviewRequestedAt && (
                <span data-rv-tip={when(listing.reviewRequestedAt)}> · requested {ago(listing.reviewRequestedAt)}</span>
              )}
              <span data-rv-tip={when(listing.updatedAt)}> · updated {ago(listing.updatedAt)}</span>
            </>
          )}
        </p>
        <div>
          <div className="flex min-w-0 items-center gap-3 text-[13px]">
            {/* Screen readers hear where generating stands, not every line of its log. */}
            <span className="sr-only" aria-live="polite">
              {view.generation ? STATE_SPOKEN[view.generation.state] : ""}
            </span>
            {listing && <Reviewers reviewers={listing.reviewers} />}
            {view.generation ? (
              <GenerationStatus
                generation={view.generation}
                showLog={showLog}
                onToggleLog={() => setShowLog((shown) => !shown)}
              />
            ) : (
              <ReviewStatus row={row} />
            )}
          </div>
          <Collapsible open={showLog && Boolean(view.generation)} className="pt-1.5">
            {view.generation && <GenerationLog generation={view.generation} />}
          </Collapsible>
        </div>
      </div>
    </li>
  );
}
