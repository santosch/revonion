import type { Generation, PrListing, PrRef } from "@revonion/schema";
import { CircleCheck, CircleDashed, CircleX, GitMerge, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { rowView, type DashboardRow } from "../dashboard";
import { button } from "../styles";
import { Avatar, ago, when } from "@revonion/ui";
import { Reviewers } from "./Reviewers";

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

const CHECKS = {
  success: { icon: CircleCheck, label: "Checks pass", tone: "text-(--rv-approve-text)" },
  failure: { icon: CircleX, label: "Checks fail", tone: "text-(--rv-needs-text)" },
  pending: { icon: CircleDashed, label: "Checks running", tone: "text-(--rv-routine-text)" },
} as const;

/** The PR's state on GitHub at a glance: CI, and whether it merges. */
function Signals({ listing }: { listing: PrListing }) {
  const checks = listing.checks ? CHECKS[listing.checks] : null;
  return (
    <span className="flex shrink-0 items-center gap-2">
      {listing.mergeable === "conflicting" && (
        <span
          className="inline-flex items-center gap-1 text-[12px] text-(--rv-needs-text)"
          title="It has merge conflicts"
        >
          <GitMerge className="size-3.5" aria-hidden />
          Conflicts
        </span>
      )}
      {checks && (
        <span role="img" title={checks.label} aria-label={checks.label}>
          <checks.icon className={`size-4 ${checks.tone}`} aria-hidden />
        </span>
      )}
    </span>
  );
}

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
        <span className="truncate text-(--rv-needs-text)">Generating failed. See the log.</span>
      )}
      {generation.log.length > 0 && (
        <button
          type="button"
          onClick={onToggleLog}
          aria-expanded={showLog}
          className="shrink-0 text-(--rv-muted) underline-offset-2 hover:text-(--rv-fg) hover:underline"
        >
          {showLog ? "Hide log" : "Log"}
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
    <span className="min-w-0 truncate text-(--rv-muted)" title={`Generated ${when(review.generatedAt)}`}>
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

  const actions = (
    <div className="flex shrink-0 items-center gap-2">
      {review && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onOpen(pr)}
          aria-label={`Open the review of ${row.key}`}
          className={button("primary", "sm")}
        >
          {opening ? "Opening…" : "Open"}
        </button>
      )}
      {view.generating && view.generation ? (
        <button
          type="button"
          onClick={() => onCancel(view.generation!)}
          aria-label={`Cancel generating ${row.key}`}
          className={button("secondary", "sm")}
        >
          Cancel
        </button>
      ) : (
        view.generate && (
          <button
            type="button"
            onClick={() => onGenerate(pr, view.generate === "new-round")}
            aria-label={`${GENERATE[view.generate]}: ${row.key}`}
            className={button("secondary", "sm")}
          >
            {GENERATE[view.generate]}
          </button>
        )
      )}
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
          {listing?.state === "merged" || listing?.state === "closed" ? (
            <span className="shrink-0 rounded px-1.5 py-px text-[11px] text-(--rv-muted) ring-1 ring-(--rv-line-strong)">
              {listing.state === "merged" ? "Merged" : "Closed"}
            </span>
          ) : (
            draft && (
              <span className="shrink-0 rounded px-1.5 py-px text-[11px] text-(--rv-muted) ring-1 ring-(--rv-line-strong)">
                Draft
              </span>
            )
          )}
          <span className="ml-auto" />
          {listing && <Signals listing={listing} />}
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
                <span title={when(listing.reviewRequestedAt)}> · requested {ago(listing.reviewRequestedAt)}</span>
              )}
              <span title={when(listing.updatedAt)}> · updated {ago(listing.updatedAt)}</span>
            </>
          )}
        </p>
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
        {showLog && view.generation && <GenerationLog generation={view.generation} />}
      </div>
    </li>
  );
}
