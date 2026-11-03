import type { Generation, PrRef } from "@onion-review/schema";
import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { rowView, type DashboardRow } from "../dashboard";
import { button } from "../styles";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeStyle: "medium" });

const WHERE: Record<Generation["runner"], string> = {
  "local": "on this machine",
  "github-actions": "in GitHub Actions",
};

const GENERATE = { "generate": "Generate", "new-round": "New round", "retry": "Try again" } as const;

function GenerationStatus({ generation }: { generation: Generation }) {
  const [showLog, setShowLog] = useState(false);
  const last = generation.log.at(-1)?.message;
  return (
    <div className="space-y-2">
      <p className="flex min-w-0 items-center gap-1.5 text-[13px]">
        {generation.state === "running" ? (
          <>
            <LoaderCircle className="size-3.5 shrink-0 animate-spin text-(--orv-accent)" aria-hidden />
            <span className="truncate text-(--orv-muted)">
              Generating {WHERE[generation.runner]}
              {last ? `: ${last}` : "…"}
            </span>
          </>
        ) : (
          <span className="truncate text-(--orv-needs-text)">Generating failed: {generation.error}</span>
        )}
        {generation.log.length > 0 && (
          <button
            type="button"
            onClick={() => setShowLog((shown) => !shown)}
            aria-expanded={showLog}
            className="shrink-0 text-(--orv-muted) underline-offset-2 hover:text-(--orv-fg) hover:underline"
          >
            {showLog ? "Hide log" : "Log"}
          </button>
        )}
      </p>
      {showLog && (
        <pre className="max-h-48 overflow-auto rounded-md bg-(--orv-sunken) px-3 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-(--orv-muted)">
          {generation.log.map((line) => `${time(line.at)}  ${line.message}`).join("\n")}
        </pre>
      )}
    </div>
  );
}

interface Props {
  row: DashboardRow;
  /** This row's review is being opened. */
  opening: boolean;
  /** Some review is being opened. */
  busy: boolean;
  onOpen: (pr: PrRef) => void;
  onGenerate: (pr: PrRef) => void;
}

/** One PR: what it is, where its review stands, and what to do next. */
export function PrRow({ row, opening, busy, onOpen, onGenerate }: Props) {
  const { pr, listing, review } = row;
  const view = rowView(row);
  const title = listing?.title ?? review?.pr.title ?? row.key;
  const url = listing?.url ?? review?.pr.url;
  const author = listing?.author ?? review?.pr.author;

  return (
    <li className="flex items-start gap-4 py-3.5">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="truncate font-medium">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="hover:text-(--orv-accent)">
              {title}
            </a>
          ) : (
            title
          )}
        </p>
        <p className="truncate text-[13px] text-(--orv-muted)">
          {row.key}
          {author && ` · ${author}`}
          {listing?.isDraft && " · draft"}
        </p>
        <div aria-live="polite">
          {view.generation ? (
            <GenerationStatus generation={view.generation} />
          ) : review ? (
            <p className="truncate text-[13px] text-(--orv-muted)">
              Round {review.round} · {review.answered}/{review.questions} decided · {when(review.generatedAt)}
              {row.newCommits && <span className="text-(--orv-accent)"> · new commits since</span>}
            </p>
          ) : (
            <p className="text-[13px] text-(--orv-subtle)">No review yet</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 gap-2 pt-0.5">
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
        {(view.generating || view.generate) && (
          <button
            type="button"
            disabled={view.generating}
            onClick={() => onGenerate(pr)}
            aria-label={view.generating ? `Generating ${row.key}` : `${GENERATE[view.generate!]}: ${row.key}`}
            className={button("secondary", "sm")}
          >
            {view.generating ? "Generating…" : GENERATE[view.generate!]}
          </button>
        )}
      </div>
    </li>
  );
}
