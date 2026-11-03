import type { PrRef, ReviewSummary, Runner } from "@onion-review/schema";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { AppHeader } from "../AppHeader";
import type { DashboardRow } from "../dashboard";
import { loadReview, parsePrLink, prKey } from "../local-server";
import type { LoadResult } from "../load-bundle";
import { button, errorBox, iconButton, textInput } from "../styles";
import type { Theme } from "../theme";
import { PrRow } from "./PrRow";
import { useDashboard } from "./useDashboard";

const RUNNERS: [Runner, string][] = [
  ["local", "This machine"],
  ["github-actions", "GitHub Actions"],
];

function RunnerSwitch({ runner, onChange }: { runner: Runner; onChange: (runner: Runner) => void }) {
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <span className="text-(--orv-muted)">Generate on</span>
      <div role="radiogroup" aria-label="Generate on" className="flex rounded-md bg-(--orv-sunken) p-0.5">
        {RUNNERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={runner === value}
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

function Section({
  title,
  rows,
  empty,
  ...handlers
}: {
  title: string;
  rows: DashboardRow[];
  /** What the section says without rows; without it, an empty section isn't shown. */
  empty?: string;
  opening: string | null;
  onOpen: (pr: PrRef) => void;
  onGenerate: (pr: PrRef) => void;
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
          {rows.map((r) => (
            <PrRow
              key={r.key}
              row={r}
              opening={handlers.opening === r.key}
              onOpen={handlers.onOpen}
              onGenerate={handlers.onGenerate}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface Props {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  /** The reviews on this machine, as first read. */
  reviews: ReviewSummary[];
  /** Why the last review didn't open, if it didn't. */
  error: string | null;
  onLoaded: (result: LoadResult) => void;
}

/** The app on `onion-review serve`: your PRs, their reviews, and generating new ones. */
export function Dashboard({ theme, onThemeChange, reviews, error, onLoaded }: Props) {
  const { dashboard, prsLoaded, errors, runner, setRunner, generate, refresh } = useDashboard(reviews);
  const [opening, setOpening] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const open = (pr: PrRef) => {
    setOpening(prKey(pr));
    void loadReview(pr).then((result) => {
      setOpening(null);
      onLoaded(result);
    });
  };

  const handlers = { opening, onOpen: open, onGenerate: (pr: PrRef) => void generate(pr) };
  const notices = [error, errors.start, errors.generations && `Generating isn't available: ${errors.generations}`];

  return (
    <div data-theme={theme} className="or-root flex h-full flex-col">
      <AppHeader theme={theme} onThemeChange={onThemeChange}>
        <RunnerSwitch runner={runner} onChange={setRunner} />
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
      </AppHeader>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-10 px-6 pt-10 pb-20">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const pr = parsePrLink(link);
              setLinkError(pr ? null : "That isn't a GitHub PR link (or owner/repo#number).");
              if (!pr) return;
              setLink("");
              void generate(pr);
            }}
            className="space-y-2"
          >
            <div className="flex gap-2">
              <input
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="Review any PR: paste its link"
                aria-label="PR link"
                className={textInput}
              />
              <button type="submit" disabled={!link.trim()} className={button("secondary")}>
                Generate
              </button>
            </div>
            {linkError && <p className="text-[13px] text-(--orv-needs-text)">{linkError}</p>}
          </form>

          {notices.filter(Boolean).map((notice) => (
            <pre key={notice} className={errorBox}>
              {notice}
            </pre>
          ))}

          {errors.prs ? (
            <p className="text-[13px] text-(--orv-needs-text)">Your PRs couldn't be listed: {errors.prs}</p>
          ) : !prsLoaded ? (
            <p className="text-[13px] text-(--orv-muted)">Asking GitHub for your PRs…</p>
          ) : (
            <>
              <Section
                title="Review requested from you"
                rows={dashboard.reviewRequested}
                empty="No open PRs ask for your review."
                {...handlers}
              />
              <Section title="Your open PRs" rows={dashboard.mine} empty="You have no open PRs." {...handlers} />
            </>
          )}
          <Section title="Other reviews on this machine" rows={dashboard.others} {...handlers} />
        </div>
      </main>
    </div>
  );
}
