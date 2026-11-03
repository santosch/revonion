import type { Generation, PrRef } from "@onion-review/schema";
import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { DashboardRow } from "../dashboard";
import { button } from "../styles";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeStyle: "medium" });

const WHERE: Record<Generation["runner"], string> = {
  "local": "on this machine",
  "github-actions": "in GitHub Actions",
};

/** A generation worth showing: one running, or one that failed after the review was made. */
function shownGeneration({ generation, review }: DashboardRow): Generation | null {
  if (!generation || generation.state === "done") return null;
  if (generation.state === "failed" && review && review.generatedAt > generation.startedAt) return null;
  return generation;
}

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
  /** The PR being opened, if any. */
  opening: boolean;
  onOpen: (pr: PrRef) => void;
  onGenerate: (pr: PrRef) => void;
}

/** One PR: what it is, where its review stands, and what to do next. */
export function PrRow({ row, opening, onOpen, onGenerate }: Props) {
  const { pr, listing, review } = row;
  const title = listing?.title ?? review?.pr.title ?? `${pr.owner}/${pr.repo}#${pr.number}`;
  const url = listing?.url ?? review?.pr.url;
  const author = listing?.author ?? review?.pr.author;
  const generation = shownGeneration(row);
  const generating = row.generation?.state === "running";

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
          {pr.owner}/{pr.repo}#{pr.number}
          {author && ` · ${author}`}
          {listing?.isDraft && " · draft"}
        </p>
        {generation ? (
          <GenerationStatus generation={generation} />
        ) : review ? (
          <p className="truncate text-[13px] text-(--orv-muted)">
            Round {review.round} · {review.answered}/{review.questions} decided · {when(review.generatedAt)}
            {row.newCommits && <span className="text-(--orv-accent)"> · new commits since</span>}
          </p>
        ) : (
          <p className="text-[13px] text-(--orv-subtle)">No review yet</p>
        )}
      </div>
      <div className="flex shrink-0 gap-2 pt-0.5">
        {review && (
          <button type="button" disabled={opening} onClick={() => onOpen(pr)} className={button("primary", "sm")}>
            {opening ? "Opening…" : "Open"}
          </button>
        )}
        {(!review || row.newCommits || generating) && (
          <button
            type="button"
            disabled={generating}
            onClick={() => onGenerate(pr)}
            className={button("secondary", "sm")}
          >
            {generating ? "Generating…" : review ? "New round" : "Generate"}
          </button>
        )}
      </div>
    </li>
  );
}
