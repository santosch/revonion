import type { Person, PrRef, ReviewSummary } from "@revonion/schema";
import { Avatar, showToast, Toasts } from "@revonion/ui";
import { Keyboard, Monitor, Moon, RefreshCw, Search, SlidersHorizontal, Sun, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import {
  authorsOf,
  greeting,
  isFiltering,
  matches,
  NO_FILTER,
  waiting,
  type DashboardRow,
  type PrFilter,
} from "../dashboard";
import { loadReview, parsePrLink, prKey } from "../local-server";
import type { LoadResult } from "../load-bundle";
import type { GenerationSettings } from "../settings/generation";
import type { SettingsSection } from "../settings/SettingsDialog";
import type { Updates } from "../settings/updates";
import type { Theme } from "../theme";
import { button, iconButton, textInput } from "../styles";
import { UpdateButton } from "../UpdateButton";
import { PrRow } from "./PrRow";
import { useDashboard } from "./useDashboard";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const THEME_ICONS = { system: Monitor, light: Sun, dark: Moon } as const;

const DRAFTS: [PrFilter["drafts"], string][] = [
  ["all", "All"],
  ["ready", "Ready"],
  ["drafts", "Drafts"],
];

function FilterBar({
  filter,
  onChange,
  authors,
}: {
  filter: PrFilter;
  onChange: (filter: PrFilter) => void;
  authors: Person[];
}) {
  const control = "h-9 rounded-md border border-(--rv-line-strong) bg-transparent text-sm transition-colors";
  return (
    <div role="search" className="flex flex-wrap items-center gap-2">
      <label className="relative min-w-56 flex-1">
        <span className="sr-only">Search PRs</span>
        <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-(--rv-subtle)" aria-hidden />
        <input
          type="search"
          value={filter.text}
          onChange={(event) => onChange({ ...filter, text: event.target.value })}
          placeholder="Search by title, repository, number or author"
          className={`${textInput} w-full pl-9`}
        />
      </label>
      <label className="sr-only" htmlFor="author-filter">
        Author
      </label>
      <select
        id="author-filter"
        value={filter.author ?? ""}
        onChange={(event) => onChange({ ...filter, author: event.target.value || null })}
        className={`${control} max-w-48 px-2.5 focus:border-(--rv-accent) focus:outline-none`}
      >
        <option value="">Any author</option>
        {authors.map((person) => (
          <option key={person.login} value={person.login}>
            {person.login}
          </option>
        ))}
      </select>
      <div role="group" aria-label="Drafts" className="flex h-9 rounded-md bg-(--rv-sunken) p-0.5">
        {DRAFTS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter.drafts === value}
            onClick={() => onChange({ ...filter, drafts: value })}
            className={`rounded px-3 text-[13px] font-medium transition-colors ${
              filter.drafts === value
                ? "bg-(--rv-surface) text-(--rv-fg) shadow-sm"
                : "text-(--rv-muted) hover:text-(--rv-fg)"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {isFiltering(filter) && (
        <button
          type="button"
          onClick={() => onChange(NO_FILTER)}
          className="px-1 text-[13px] text-(--rv-muted) underline-offset-2 hover:text-(--rv-fg) hover:underline"
        >
          Clear
        </button>
      )}
    </div>
  );
}

interface Rows {
  opening: string | null;
  onOpen: (pr: PrRef) => void;
  onGenerate: (pr: PrRef, newRound: boolean) => void;
  onCancel: Parameters<typeof PrRow>[0]["onCancel"];
}

/** A section while GitHub is asked the first time: rows of the right height, so nothing jumps. */
function SkeletonSection({ title, rows }: { title: string; rows: number }) {
  return (
    <section className="space-y-1" aria-busy="true">
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="divide-y divide-(--rv-line)">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="flex animate-pulse items-start gap-3.5 py-4" aria-hidden>
            <span className="size-8 shrink-0 rounded-full bg-(--rv-sunken)" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex min-h-8 items-center">
                <span className="h-3.5 rounded bg-(--rv-sunken)" style={{ width: `${55 - i * 8}%` }} />
              </div>
              <span className="block h-3 w-1/3 rounded bg-(--rv-sunken)" />
              <span className="block h-3 w-1/4 rounded bg-(--rv-sunken)" />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Section({
  title,
  rows,
  filter,
  empty,
  ...handlers
}: Rows & {
  title: string;
  rows: DashboardRow[];
  filter: PrFilter;
  /** What the section says without rows; without it, an empty section isn't shown. */
  empty?: string;
}) {
  const shown = rows.filter((row) => matches(row, filter));
  if (rows.length === 0 && !empty) return null;
  const filtered = isFiltering(filter);
  return (
    <section className="space-y-1">
      <h2 className="text-sm font-semibold">
        {title}
        {rows.length > 0 && (
          <span className="ml-1.5 font-normal text-(--rv-subtle)">
            {filtered ? `${shown.length} of ${rows.length}` : rows.length}
          </span>
        )}
      </h2>
      {shown.length === 0 ? (
        <p className="py-3 text-[13px] text-(--rv-subtle)">{rows.length > 0 ? "None match the filters." : empty}</p>
      ) : (
        <ul className="divide-y divide-(--rv-line)">
          {shown.map((row) => (
            <PrRow
              key={row.key}
              row={row}
              opening={handlers.opening === row.key}
              busy={handlers.opening !== null}
              onOpen={handlers.onOpen}
              onGenerate={handlers.onGenerate}
              onCancel={handlers.onCancel}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface Props {
  theme: Theme;
  /** How new reviews are made. */
  settings: GenerationSettings;
  /** Opens the settings at a section. */
  onSettings: (section: SettingsSection) => void;
  /** The reviews on this machine, as first read. */
  reviews: ReviewSummary[];
  /** Why the review the app was asked to show didn't open, if it didn't. */
  error: string | null;
  onLoaded: (result: LoadResult) => void;
  /** Whether a newer Revonion is out: an icon in the header while one is. */
  updates: Updates;
}

/** The app on `revonion serve`: your PRs, their reviews, and generating new ones. */
export function Dashboard({ reviews, error, onLoaded, theme, settings, onSettings, updates }: Props) {
  const data = useDashboard(reviews, settings);
  const ThemeIcon = THEME_ICONS[theme];
  // The review the app was asked to show and couldn't: said once.
  useEffect(() => {
    if (error) showToast({ tone: "error", title: "The review didn't open", text: error });
  }, [error]);
  const { dashboard, errors } = data;
  const [filter, setFilter] = useState<PrFilter>(NO_FILTER);
  const [opening, setOpening] = useState<string | null>(null);

  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // When the dashboard opened: the greeting fits the time of day then.
  const [openedAt] = useState(() => new Date());

  const open = (pr: PrRef) => {
    setOpening(prKey(pr));

    void loadReview(pr).then((result) => {
      setOpening(null);
      if (result.ok) onLoaded(result);
      else showToast({ tone: "error", title: "The review didn't open", text: result.error });
    });
  };

  const rows: Rows = {
    opening,
    onOpen: open,
    onGenerate: (pr, newRound) => void data.generate(pr, newRound),
    onCancel: (generation) => void data.cancel(generation),
  };
  const { requested, prepared } = waiting(dashboard);
  const summary = errors.prs
    ? "GitHub couldn't be asked for your PRs."
    : !data.prsLoaded
      ? "Asking GitHub for your PRs…"
      : requested === 0
        ? "No PR waits for your review."
        : `${plural(requested, "PR waits", "PRs wait")} for your review${
            prepared > 0 ? ` · ${prepared} ${prepared === 1 ? "is" : "are"} prepared for you` : ""
          }.`;

  return (
    <div data-theme={theme} className="rv-root flex h-full flex-col">
      <header className="shrink-0 border-b border-(--rv-line)">
        <div className="mx-auto max-w-4xl space-y-6 px-6 pt-7 pb-5">
          <div className="flex items-start gap-4">
            <img src="/revonion.svg" alt="" className="size-12 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[12px] font-semibold tracking-wide text-(--rv-subtle)">Revonion</p>
              <h1 className="text-[22px] leading-tight font-semibold tracking-tight">
                {greeting(openedAt, data.viewer)}
              </h1>
              <p className="text-[14px] text-(--rv-muted)" aria-live="polite">
                {summary}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={refreshing || data.prsLoading}
                onClick={() => {
                  setRefreshing(true);
                  void data.refresh().finally(() => setRefreshing(false));
                }}
                title={data.prsLoading ? "Asking GitHub…" : "Refresh"}
                aria-label="Refresh"
                className={iconButton}
              >
                {/* Turning while GitHub is asked: the lists shown may still change. */}
                <RefreshCw className={`size-4 ${refreshing || data.prsLoading ? "animate-spin" : ""}`} aria-hidden />
              </button>
              <span className="mx-1 h-5 w-px bg-(--rv-line)" aria-hidden />
              <UpdateButton updates={updates} onOpen={() => onSettings("updates")} />
              <button
                type="button"
                onClick={() => onSettings("generation")}
                title="How new reviews are made"
                aria-label="Generation settings"
                className={iconButton}
              >
                <SlidersHorizontal className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => onSettings("appearance")}
                title="Appearance"
                aria-label="Appearance settings"
                className={iconButton}
              >
                <ThemeIcon className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => onSettings("keyboard")}
                title="Keyboard shortcuts"
                aria-label="Keyboard shortcuts"
                className={iconButton}
              >
                <Keyboard className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => onSettings("profile")}
                title={data.viewer ? `Signed in to GitHub as ${data.viewer.login}` : "Profile"}
                aria-label="Profile"
                className="ml-1 rounded-full ring-2 ring-transparent transition hover:ring-(--rv-line-strong)"
              >
                {data.viewer ? (
                  <Avatar who={data.viewer} size={28} />
                ) : (
                  <span className="flex size-7 items-center justify-center rounded-full bg-(--rv-sunken) text-(--rv-muted)">
                    <UserRound className="size-4" aria-hidden />
                  </span>
                )}
              </button>
            </div>
          </div>
          <FilterBar filter={filter} onChange={setFilter} authors={authorsOf(dashboard)} />
        </div>
      </header>

      {/* The scrollbar's room on both sides, so the list lines up with the header. */}
      <main className="relative min-h-0 flex-1 [scrollbar-gutter:stable_both-edges] overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-10 px-6 pt-8 pb-20">
          {errors.generations && (
            <p role="status" className="text-[13px] text-(--rv-needs-text)">
              Generating isn't available: {errors.generations}
            </p>
          )}
          {errors.prs && (
            <p role="status" className="text-[13px] text-(--rv-needs-text)">
              Your PRs couldn't be listed: {errors.prs}
            </p>
          )}

          {/* Lists read earlier (also on an earlier start) stay while GitHub is asked again, and when a
              refresh fails, so their reviews stay reachable. The first time, rows hold their place. */}
          {data.prsLoaded ? (
            <>
              <Section
                title="Waiting for your review"
                rows={dashboard.reviewRequested}
                filter={filter}
                {...(errors.prs ? {} : { empty: "No open PR asks for your review." })}
                {...rows}
              />
              <Section
                title="Your open PRs"
                rows={dashboard.mine}
                filter={filter}
                {...(errors.prs ? {} : { empty: "You have no open PRs." })}
                {...rows}
              />
              {/* Which reviews are "other" depends on GitHub's lists, so it waits for them. */}
              <Section title="Other reviews on this machine" rows={dashboard.others} filter={filter} {...rows} />
            </>
          ) : (
            <>
              <SkeletonSection title="Waiting for your review" rows={3} />
              <SkeletonSection title="Your open PRs" rows={2} />
            </>
          )}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              const pr = parsePrLink(link);
              setLinkError(pr ? null : "That isn't a GitHub PR link (or owner/repo#number).");
              if (pr) void data.generate(pr).then((started) => started && setLink(""));
            }}
            className="space-y-2"
          >
            <h2 className="text-sm font-semibold">Review another PR</h2>
            <div className="flex gap-2">
              <input
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="Paste its link, or owner/repo#number"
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
              <p id="pr-link-error" className="text-[13px] text-(--rv-needs-text)">
                {linkError}
              </p>
            )}
          </form>
        </div>
      </main>
      <Toasts />
    </div>
  );
}
