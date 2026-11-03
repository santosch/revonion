import type { PrRef, ReviewSummary, Runner } from "@onion-review/schema";
import { RefreshCw, X } from "lucide-react";
import { useState } from "react";
import type { DashboardRow } from "../dashboard";
import { loadReview, parsePrLink, prKey } from "../local-server";
import type { LoadResult } from "../load-bundle";
import { Screen, type ThemeProps } from "../Screen";
import { button, errorBox, iconButton, textInput } from "../styles";
import { PrRow } from "./PrRow";
import { Settings } from "./Settings";
import { useDashboard } from "./useDashboard";

const RUNNER_LABELS: Record<Runner, string> = { "local": "This machine", "github-actions": "GitHub Actions" };

function RunnerSwitch({ runner, onChange }: { runner: Runner; onChange: (runner: Runner) => void }) {
  return (
    <div role="group" aria-label="Generate on" className="flex items-center gap-2 text-[13px]">
      <span className="text-(--orv-muted)">Generate on</span>
      <div className="flex rounded-md bg-(--orv-sunken) p-0.5">
        {(Object.entries(RUNNER_LABELS) as [Runner, string][]).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={runner === value}
            onClick={() => onChange(value)}
            className={`h-7 rounded px-2.5 font-medium transition-colors ${
              runner === value
                ? "bg-(--orv-surface) text-(--orv-fg) shadow-sm"
                : "text-(--orv-muted) hover:text-(--orv-fg)"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Something that went wrong, until it's dismissed (or the next refresh). */
function Notice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div role="alert" className={`${errorBox} flex items-start gap-3`}>
      <pre className="min-w-0 flex-1 font-[inherit] whitespace-pre-wrap">{text}</pre>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

interface Rows {
  opening: string | null;
  onOpen: (pr: PrRef) => void;
  onGenerate: (pr: PrRef) => void;
}

function Section({
  title,
  rows,
  empty,
  opening,
  onOpen,
  onGenerate,
}: Rows & {
  title: string;
  rows: DashboardRow[];
  /** What the section says without rows; without it, an empty section isn't shown. */
  empty?: string;
}) {
  if (rows.length === 0 && !empty) return null;
  return (
    <section className="space-y-1">
      <h2 className="text-sm font-semibold">
        {title}
        {rows.length > 0 && <span className="ml-1.5 font-normal text-(--orv-subtle)">{rows.length}</span>}
      </h2>
      {rows.length === 0 ? (
        <p className="py-3 text-[13px] text-(--orv-subtle)">{empty}</p>
      ) : (
        <ul className="divide-y divide-(--orv-line)">
          {rows.map((row) => (
            <PrRow
              key={row.key}
              row={row}
              opening={opening === row.key}
              busy={opening !== null}
              onOpen={onOpen}
              onGenerate={onGenerate}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface Props extends ThemeProps {
  /** The reviews on this machine, as first read. */
  reviews: ReviewSummary[];
  /** Why the review the app was asked to show didn't open, if it didn't. */
  error: string | null;
  onLoaded: (result: LoadResult) => void;
}

/** The app on `onion-review serve`: your PRs, their reviews, and generating new ones. */
export function Dashboard({ reviews, error, onLoaded, ...theme }: Props) {
  const { dashboard, prsLoaded, errors, clearStartError, runner, setRunner, style, setStyle, generate, refresh } =
    useDashboard(reviews);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState(error);
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const open = (pr: PrRef) => {
    setOpening(prKey(pr));
    setOpenError(null);
    void loadReview(pr).then((result) => {
      setOpening(null);
      if (result.ok) onLoaded(result);
      else setOpenError(result.error);
    });
  };

  const rows: Rows = { opening, onOpen: open, onGenerate: (pr) => void generate(pr) };
  const notices = [
    openError && { text: openError, dismiss: () => setOpenError(null) },
    errors.start && { text: errors.start, dismiss: clearStartError },
  ].filter((notice) => !!notice);

  return (
    <Screen
      {...theme}
      controls={
        <>
          <RunnerSwitch runner={runner} onChange={setRunner} />
          <Settings style={style} onStyleChange={setStyle} />
          <button
            type="button"
            disabled={refreshing}
            onClick={() => {
              setRefreshing(true);
              void refresh().finally(() => setRefreshing(false));
            }}
            title="Refresh"
            aria-label="Refresh"
            className={iconButton}
          >
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
          </button>
        </>
      }
    >
      <div className="mx-auto max-w-3xl space-y-10 px-6 pt-10 pb-20">
        <h1 className="sr-only">Your PRs</h1>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const pr = parsePrLink(link);
            setLinkError(pr ? null : "That isn't a GitHub PR link (or owner/repo#number).");
            if (pr) void generate(pr).then((started) => started && setLink(""));
          }}
          className="space-y-2"
        >
          <div className="flex gap-2">
            <input
              value={link}
              onChange={(event) => setLink(event.target.value)}
              placeholder="Review any PR: paste its link"
              aria-label="PR link"
              aria-invalid={linkError !== null}
              aria-describedby={linkError ? "pr-link-error" : undefined}
              className={textInput}
            />
            <button type="submit" disabled={!link.trim()} className={button("secondary")}>
              Generate
            </button>
          </div>
          {linkError && (
            <p id="pr-link-error" className="text-[13px] text-(--orv-needs-text)">
              {linkError}
            </p>
          )}
        </form>

        {notices.map((notice) => (
          <Notice key={notice.text} text={notice.text} onDismiss={notice.dismiss} />
        ))}
        {errors.generations && (
          <p role="status" className="text-[13px] text-(--orv-needs-text)">
            Generating isn't available: {errors.generations}
          </p>
        )}
        {errors.prs && (
          <p role="status" className="text-[13px] text-(--orv-needs-text)">
            Your PRs couldn't be listed: {errors.prs}
          </p>
        )}

        {/* Lists read earlier stay when a refresh fails, so their reviews stay reachable. */}
        {!prsLoaded ? (
          <p className="text-[13px] text-(--orv-muted)">Asking GitHub for your PRs…</p>
        ) : (
          <>
            <Section
              title="Review requested from you"
              rows={dashboard.reviewRequested}
              {...(errors.prs ? {} : { empty: "No open PRs ask for your review." })}
              {...rows}
            />
            <Section
              title="Your open PRs"
              rows={dashboard.mine}
              {...(errors.prs ? {} : { empty: "You have no open PRs." })}
              {...rows}
            />
          </>
        )}
        <Section title="Other reviews on this machine" rows={dashboard.others} {...rows} />
      </div>
    </Screen>
  );
}
