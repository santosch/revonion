import type { Agent, Profile, Runner, WritingStyle } from "@revonion/schema";
import { ago, Avatar, DiffOptionsList, SHORTCUT_HELP, when, type DiffMode, type DiffOptions } from "@revonion/ui";
import {
  Check,
  CircleArrowUp,
  CircleHelp,
  ExternalLink,
  Keyboard,
  LoaderCircle,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  FileDiff,
  Sparkles,
  Sun,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { loadProfile } from "../local-server";
import type { Theme } from "../theme";
import { button } from "../styles";
import type { GenerationSettings } from "./generation";
import type { Updates } from "./updates";

// Revonion's settings in one window: who it acts as on GitHub, how new reviews are made, how it
// looks, and its keyboard shortcuts. A list of sections on the left, the chosen one on the right.

export type SettingsSection = "profile" | "generation" | "appearance" | "diff" | "keyboard" | "updates";

const SECTIONS: { id: SettingsSection; label: string; icon: LucideIcon; text: string }[] = [
  {
    id: "profile",
    label: "Profile",
    icon: UserRound,
    text: "The GitHub account Revonion reads PRs and writes your reviews as.",
  },
  {
    id: "generation",
    label: "Generation",
    icon: Sparkles,
    text: "How new reviews and new rounds are made. Reviews made already stay as they are.",
  },
  { id: "appearance", label: "Appearance", icon: Palette, text: "How Revonion looks on this computer." },
  {
    id: "diff",
    label: "Diff view",
    icon: FileDiff,
    text: "How the changes of a PR show in a review: the code pages, the decisions' code, the files of a group.",
  },
  {
    id: "keyboard",
    label: "Keyboard",
    icon: Keyboard,
    text: "In a review, the keyboard does it all. Press ? there to see these at any time.",
  },
  {
    id: "updates",
    label: "Updates",
    icon: CircleArrowUp,
    text: "Whether a newer Revonion is out, and how to update to it.",
  },
];

interface Choice<T> {
  value: T;
  label: string;
  text: string;
}

const RUNNERS: Choice<Runner>[] = [
  {
    value: "local",
    label: "This computer",
    text: "Your coding agent runs here, on your subscription or API key. The PR's code is checked out in Revonion's storage.",
  },
  {
    value: "github-actions",
    label: "GitHub Actions",
    text: "The repository's revonion workflow runs it, on the repository's API key. Needs the workflow and its secret in the repository.",
  },
];

const AGENTS: Choice<Agent>[] = [
  {
    value: "claude-code",
    label: "Claude Code",
    text: "Your Claude Code, signed in as it is. The analysis is tuned on it, and its cost is limited per review.",
  },
  {
    value: "codex",
    label: "Codex",
    text: "Your Codex CLI, signed in as it is. Finds more concrete bugs, asks fewer of the big questions. Its cost isn't limited per review.",
  },
];

const STYLES: Choice<WritingStyle>[] = [
  {
    value: "ste",
    label: "Simplified Technical English",
    text: "Short sentences, one idea each, common words: the rules of aircraft manuals.",
  },
  { value: "detailed", label: "Detailed Claudish", text: "Full prose that explains more, in longer sentences." },
  { value: "caveman", label: "Caveman", text: "As short as it gets. Fragments, facts only." },
];

const THEMES: { value: Theme; label: string; icon: LucideIcon }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

/** A group of settings: what it is, what it does, then its controls. */
function Setting({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-b border-(--rv-line) py-6 first:pt-0 last:border-b-0">
      <div className="space-y-1">
        <h3 className="text-[14px] font-semibold">{title}</h3>
        {text && <p className="text-[13px] leading-relaxed text-(--rv-muted)">{text}</p>}
      </div>
      {children}
    </section>
  );
}

function Choices<T extends string>({
  name,
  choices,
  value,
  onChange,
}: {
  name: string;
  choices: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" className="space-y-0.5">
      {choices.map((choice) => (
        <label
          key={choice.value}
          className="flex cursor-pointer gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-(--rv-sunken) has-checked:bg-(--rv-accent-soft)"
        >
          <input
            type="radio"
            name={name}
            checked={value === choice.value}
            onChange={() => onChange(choice.value)}
            className="mt-0.5 size-4 shrink-0 accent-(--rv-accent)"
          />
          <span className="space-y-0.5">
            <span className="block text-[13.5px] font-medium">{choice.label}</span>
            <span className="block text-[12.5px] leading-snug text-(--rv-muted)">{choice.text}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** A fact as a row: what it is on the left, its value on the right. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-(--rv-line) py-3 text-[13px] last:border-b-0">
      <dt className="text-(--rv-muted)">{label}</dt>
      <dd className="min-w-0 text-right break-all">{children}</dd>
    </div>
  );
}

const code = "rounded bg-(--rv-sunken) px-1.5 py-0.5 font-mono text-[12px]";

const TOKEN_FROM: Record<Profile["token"], ReactNode> = {
  gh: (
    <>
      From the GitHub CLI: the account you signed in to with <code className={code}>gh auth login</code>.
    </>
  ),
  GITHUB_TOKEN: (
    <>
      From the <code className={code}>GITHUB_TOKEN</code> environment variable of the terminal Revonion started in.
    </>
  ),
  GH_TOKEN: (
    <>
      From the <code className={code}>GH_TOKEN</code> environment variable of the terminal Revonion started in.
    </>
  ),
};

function ProfileSection() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadProfile().then(
      (loaded) => !cancelled && setProfile(loaded),
      (reason: unknown) => !cancelled && setError((reason as Error).message)
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p className="text-[13px] text-(--rv-needs-text)">The profile can't be read: {error}</p>;
  if (!profile) {
    return (
      <p className="flex items-center gap-2 text-[13px] text-(--rv-muted)">
        <LoaderCircle className="size-4 animate-spin" aria-hidden /> Asking GitHub who you are…
      </p>
    );
  }
  const { github } = profile;
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        {github ? (
          <Avatar who={github} size={64} />
        ) : (
          <span className="flex size-16 items-center justify-center rounded-full bg-(--rv-sunken) text-(--rv-subtle)">
            <UserRound className="size-7" aria-hidden />
          </span>
        )}
        <div className="min-w-0 space-y-0.5">
          <p className="truncate text-[18px] font-semibold">
            {github ? (github.name ?? github.login) : "No GitHub account"}
          </p>
          {github ? (
            <a
              href={github.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[13px] text-(--rv-accent) hover:underline"
            >
              @{github.login} <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : (
            <p className="text-[13px] text-(--rv-needs-text)">{profile.error}</p>
          )}
          <p className="text-[12px] leading-snug text-(--rv-subtle)">{TOKEN_FROM[profile.token]}</p>
        </div>
      </div>
      <dl>
        <Fact label="Another account">
          {profile.token === "gh" ? (
            <>
              <code className={code}>gh auth switch</code>, then restart Revonion
            </>
          ) : (
            <>Set the variable to another token, then restart Revonion</>
          )}
        </Fact>
        <Fact label="Reviews are kept in">
          <code className="font-mono text-[12px]">{profile.storage}</code>
        </Fact>
        <Fact label="Version">{profile.version}</Fact>
      </dl>
    </div>
  );
}

const short = (sha: string | undefined) => sha?.slice(0, 7) ?? "";

/** What runs, as a version or a checkout's commit with its date. */
function Build({ build }: { build: { version?: string; commit?: string; date?: string } }) {
  if (build.commit) {
    return (
      <>
        <code className="font-mono text-[12px]">{short(build.commit)}</code>
        {build.date && <span className="text-(--rv-muted)">, from {ago(build.date)}</span>}
      </>
    );
  }
  return <>{build.version}</>;
}

function UpdatesSection({ updates }: { updates: Updates }) {
  const { status, checking, error, check } = updates;
  const tone = !status
    ? { icon: LoaderCircle, className: "bg-(--rv-sunken) text-(--rv-muted)" }
    : status.available
      ? { icon: CircleArrowUp, className: "bg-(--rv-accent-soft) text-(--rv-accent)" }
      : status.available === false
        ? { icon: Check, className: "bg-(--rv-approve-soft) text-(--rv-approve-text)" }
        : { icon: CircleHelp, className: "bg-(--rv-sunken) text-(--rv-muted)" };
  const Icon = tone.icon;
  const title = !status
    ? error
      ? "Revonion can't be asked"
      : "Checking for a newer Revonion…"
    : status.available
      ? "A newer Revonion is out"
      : status.available === false
        ? "Revonion is up to date"
        : "Whether a newer Revonion is out can't be told";
  const detail = !status
    ? error
    : status.available && status.install === "checkout"
      ? `GitHub's main branch has ${status.behind === 1 ? "1 commit" : `${status.behind} commits`} your checkout hasn't.`
      : status.available
        ? `Version ${status.latest?.version} is on npm; you have ${status.current.version}.`
        : status.error;
  const more = (status?.behind ?? 0) - (status?.changes?.length ?? 0);
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${tone.className}`}>
          <Icon className={`size-5 ${!status && !error ? "animate-spin" : ""}`} aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-[15px] font-semibold">{title}</p>
          {detail && <p className="text-[13px] leading-snug text-(--rv-muted)">{detail}</p>}
        </div>
        <button type="button" onClick={check} disabled={checking} className={button("secondary", "sm")}>
          <RefreshCw className={`size-3.5 ${checking ? "animate-spin" : ""}`} aria-hidden />
          {checking ? "Checking…" : "Check now"}
        </button>
      </div>

      {status && (
        <dl>
          <Fact label="Installed as">
            {status.install === "checkout" ? (
              <>
                A checkout of the repository in <code className="font-mono text-[12px]">{status.where}</code>
              </>
            ) : (
              "The npm package"
            )}
          </Fact>
          <Fact label="Running">
            <Build build={status.current} />
          </Fact>
          {status.latest && (
            <Fact label={status.install === "checkout" ? "Newest on GitHub" : "Newest on npm"}>
              <a
                href={status.latest.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-(--rv-accent) hover:underline"
              >
                <span>
                  <Build build={status.latest} />
                </span>
                <ExternalLink className="size-3" aria-hidden />
              </a>
            </Fact>
          )}
          <Fact label="Checked">
            <span title={when(status.checkedAt)}>{ago(status.checkedAt)}</span>
          </Fact>
        </dl>
      )}

      {status?.available && status.changes && status.changes.length > 0 && (
        <Setting title="What's new">
          <ul className="space-y-1.5 text-[13px]">
            {status.changes.map((change) => (
              <li key={change.sha} className="flex items-baseline gap-3">
                <a
                  href={change.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 truncate hover:text-(--rv-accent) hover:underline"
                >
                  {change.title}
                </a>
                <span className="shrink-0 text-[12px] text-(--rv-subtle)" title={when(change.date)}>
                  {ago(change.date)}
                </span>
              </li>
            ))}
          </ul>
          {more > 0 && <p className="text-[12.5px] text-(--rv-muted)">And {more} more.</p>}
        </Setting>
      )}

      {status && status.available !== false && status.steps.length > 0 && (
        <Setting
          title="How to update"
          text={status.install === "checkout" ? `In a terminal, in ${status.where}:` : "In a terminal:"}
        >
          <pre className="overflow-x-auto rounded-lg bg-(--rv-sunken) px-4 py-3 font-mono text-[12.5px] leading-relaxed">
            {status.steps.join("\n")}
          </pre>
          <p className="text-[12.5px] leading-snug text-(--rv-muted)">
            The last command stops Revonion, and this window with it; a review being made then stops too. Open Revonion
            again from your app menu, or with{" "}
            <code className={code}>{status.install === "checkout" ? "pnpm revonion" : "revonion"}</code>.
          </p>
        </Setting>
      )}
    </div>
  );
}

function GenerationSection({ settings }: { settings: GenerationSettings }) {
  return (
    <div>
      <Setting title="Where reviews are made">
        <Choices name="runner" choices={RUNNERS} value={settings.runner} onChange={settings.setRunner} />
      </Setting>
      {settings.runner === "local" && (
        <Setting title="Agent" text="The coding agent that analyses the PR on this computer.">
          <Choices name="agent" choices={AGENTS} value={settings.agent} onChange={settings.setAgent} />
        </Setting>
      )}
      <Setting title="Writing style" text="How the review's texts are written: summaries, decisions and warnings.">
        <Choices name="style" choices={STYLES} value={settings.style} onChange={settings.setStyle} />
      </Setting>
    </div>
  );
}

/** A little window in the theme's colours. */
function ThemePreview({ theme }: { theme: Theme }) {
  const window = (scheme: "light" | "dark") => (
    <span className={`flex h-full flex-1 flex-col gap-1 p-2 ${scheme === "light" ? "bg-[#fafafa]" : "bg-[#111113]"}`}>
      <span className={`h-1.5 w-2/3 rounded-full ${scheme === "light" ? "bg-[#d4d4d8]" : "bg-[#3f3f46]"}`} />
      <span className={`h-1.5 w-1/2 rounded-full ${scheme === "light" ? "bg-[#e4e4e7]" : "bg-[#2a2a2e]"}`} />
      <span className="mt-auto h-2.5 w-8 rounded bg-(--rv-accent)" />
    </span>
  );
  return (
    <span className="flex h-20 w-full overflow-hidden rounded-md">
      {theme === "dark" ? window("dark") : window("light")}
      {theme === "system" && window("dark")}
    </span>
  );
}

function AppearanceSection({ theme, onTheme }: { theme: Theme; onTheme: (theme: Theme) => void }) {
  return (
    <Setting title="Theme" text="System follows your computer's light or dark mode, also when it changes.">
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3">
        {THEMES.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={theme === value}
            onClick={() => onTheme(value)}
            className={`space-y-2 rounded-lg p-1.5 text-left ring-1 transition ${
              theme === value ? "ring-2 ring-(--rv-accent)" : "ring-(--rv-line-strong) hover:ring-(--rv-subtle)"
            }`}
          >
            <ThemePreview theme={value} />
            <span className="flex items-center gap-1.5 px-1 pb-0.5 text-[13px] font-medium">
              <Icon className="size-3.5 text-(--rv-muted)" aria-hidden />
              {label}
            </span>
          </button>
        ))}
      </div>
    </Setting>
  );
}

const LAYOUTS: { value: DiffMode; label: string; text: string }[] = [
  { value: "split", label: "Split", text: "The old code on the left, the new on the right." },
  { value: "unified", label: "Unified", text: "Removed and added lines one under the other, in one column." },
];

/** A little diff in the layout's shape: removed lines in red, added in green. */
function LayoutPreview({ mode }: { mode: DiffMode }) {
  const line = (tone: "del" | "add" | "ctx", width: string) => (
    <span
      className={`block h-1.5 rounded-full ${
        tone === "del" ? "bg-(--rv-del)/70" : tone === "add" ? "bg-(--rv-add)/70" : "bg-(--rv-line-strong)"
      }`}
      style={{ width }}
    />
  );
  const row = (tone: "del" | "add" | "ctx") =>
    tone === "ctx" ? "" : tone === "del" ? "bg-(--rv-del-soft)" : "bg-(--rv-add-soft)";
  if (mode === "split") {
    return (
      <span className="grid h-20 grid-cols-2 gap-px overflow-hidden rounded-md bg-(--rv-line) text-left">
        {(["old", "new"] as const).map((side) => (
          <span key={side} className="flex flex-col gap-1 bg-(--rv-canvas) py-2">
            <span className="px-2">{line("ctx", "70%")}</span>
            <span className={`px-2 py-0.5 ${row(side === "old" ? "del" : "add")}`}>
              {line(side === "old" ? "del" : "add", "60%")}
            </span>
            <span className="px-2">{line("ctx", "45%")}</span>
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="flex h-20 flex-col gap-1 overflow-hidden rounded-md bg-(--rv-canvas) py-2 ring-1 ring-(--rv-line)">
      <span className="px-2">{line("ctx", "45%")}</span>
      <span className={`px-2 py-0.5 ${row("del")}`}>{line("del", "40%")}</span>
      <span className={`px-2 py-0.5 ${row("add")}`}>{line("add", "50%")}</span>
      <span className="px-2">{line("ctx", "30%")}</span>
    </span>
  );
}

function DiffSection({
  mode,
  onMode,
  options,
  onOptions,
}: {
  mode: DiffMode;
  onMode: (mode: DiffMode) => void;
  options: DiffOptions;
  onOptions: (options: DiffOptions) => void;
}) {
  return (
    <>
      <Setting
        title="Layout"
        text="Split needs a wide window; on a narrow one, unified reads better. In a review, d switches between them."
      >
        <div role="radiogroup" aria-label="Diff layout" className="grid grid-cols-2 gap-3">
          {LAYOUTS.map(({ value, label, text }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => onMode(value)}
              className={`space-y-2 rounded-lg p-1.5 text-left ring-1 transition ${
                mode === value ? "ring-2 ring-(--rv-accent)" : "ring-(--rv-line-strong) hover:ring-(--rv-subtle)"
              }`}
            >
              <LayoutPreview mode={value} />
              <span className="block space-y-0.5 px-1 pb-0.5">
                <span className="block text-[13px] font-medium">{label}</span>
                <span className="block text-[12px] leading-snug text-(--rv-muted)">{text}</span>
              </span>
            </button>
          ))}
        </div>
      </Setting>
      <Setting title="Less to read" text="What the diff leaves out or folds, so the changes that matter stand out.">
        <DiffOptionsList options={options} onChange={onOptions} />
      </Setting>
    </>
  );
}

function KeyboardSection() {
  return (
    <dl>
      {SHORTCUT_HELP.map((entry) => (
        <div
          key={entry.label}
          className="flex items-center justify-between gap-6 border-b border-(--rv-line) py-2.5 text-[13px] last:border-b-0"
        >
          <dt>{entry.label}</dt>
          <dd className="flex shrink-0 gap-1">
            {entry.keys.map((key) =>
              key === "…" ? (
                <span key={key} className="text-(--rv-subtle)">
                  …
                </span>
              ) : (
                <kbd
                  key={key}
                  className="min-w-6 rounded border border-b-2 border-(--rv-line-strong) bg-(--rv-surface) px-1.5 py-0.5 text-center font-mono text-[11.5px]"
                >
                  {key}
                </kbd>
              )
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  /** The section shown; null closes the window. */
  section: SettingsSection | null;
  onSection: (section: SettingsSection | null) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  diffMode: DiffMode;
  onDiffMode: (mode: DiffMode) => void;
  diffOptions: DiffOptions;
  onDiffOptions: (options: DiffOptions) => void;
  /** How reviews are made; without it (no server to make them), the section isn't there. */
  generation?: GenerationSettings;
  /** Whether a newer Revonion is out; without it (no server to ask), the section isn't there. */
  updates?: Updates;
}

/** The settings window: a modal over the app, its sections in a list on the left. */
export function SettingsDialog({
  section,
  onSection,
  theme,
  onTheme,
  diffMode,
  onDiffMode,
  diffOptions,
  onDiffOptions,
  generation,
  updates,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (section && !element.open) {
      element.showModal();
      content.current?.focus({ preventScroll: true });
    }
    if (!section && element.open) element.close();
  }, [section]);

  const sections = SECTIONS.filter((s) => (s.id !== "generation" || generation) && (s.id !== "updates" || updates));
  const shown = sections.find((s) => s.id === section) ?? sections[0]!;

  return (
    <dialog
      ref={dialog}
      data-theme={theme}
      aria-label="Settings"
      onClose={() => onSection(null)}
      // A click on the backdrop (the dialog element itself, outside its content) closes it.
      onClick={(event) => event.target === dialog.current && onSection(null)}
      className="rv-root m-auto h-[min(640px,calc(100vh-4rem))] w-[min(880px,calc(100vw-2rem))] overflow-hidden rounded-xl bg-(--rv-surface) p-0 text-(--rv-fg) shadow-2xl ring-1 ring-(--rv-line-strong) backdrop:bg-black/40 backdrop:backdrop-blur-[2px]"
    >
      {section && (
        <div className="flex h-full">
          <nav className="flex w-56 shrink-0 flex-col gap-0.5 bg-(--rv-sidebar) p-3 max-sm:w-14">
            <p className="px-2.5 pt-1 pb-3 text-[12px] font-semibold tracking-wide text-(--rv-subtle) max-sm:hidden">
              Settings
            </p>
            {sections.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={id === shown.id ? "page" : undefined}
                onClick={() => onSection(id)}
                title={label}
                className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] transition-colors ${
                  id === shown.id
                    ? "bg-(--rv-surface) font-medium text-(--rv-fg) shadow-sm ring-1 ring-(--rv-line)"
                    : "text-(--rv-muted) hover:bg-(--rv-sunken) hover:text-(--rv-fg)"
                }`}
              >
                <span className="relative shrink-0">
                  <Icon className="size-4" aria-hidden />
                  {/* A newer Revonion is out: a dot on the entry, where the narrow list still shows it. */}
                  {id === "updates" && updates?.status?.available && (
                    <span
                      className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-(--rv-accent) ring-2 ring-(--rv-sidebar)"
                      aria-label="A newer Revonion is out"
                    />
                  )}
                </span>
                <span className="max-sm:hidden">{label}</span>
              </button>
            ))}
          </nav>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex items-start gap-4 border-b border-(--rv-line) px-8 pt-6 pb-5">
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-[18px] font-semibold tracking-tight">{shown.label}</h2>
                <p className="text-[13px] text-(--rv-muted)">{shown.text}</p>
              </div>
              <button
                type="button"
                onClick={() => onSection(null)}
                aria-label="Close settings"
                className="-mr-2 flex size-8 items-center justify-center rounded-md text-(--rv-muted) transition-colors hover:bg-(--rv-sunken) hover:text-(--rv-fg)"
              >
                <X className="size-4" aria-hidden />
              </button>
            </header>
            {/* Has the focus when the window opens, so the arrow keys scroll it and no button looks chosen. */}
            <div ref={content} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-8 py-6 outline-none">
              {shown.id === "profile" && <ProfileSection />}
              {shown.id === "generation" && generation && <GenerationSection settings={generation} />}
              {shown.id === "appearance" && <AppearanceSection theme={theme} onTheme={onTheme} />}
              {shown.id === "diff" && (
                <DiffSection mode={diffMode} onMode={onDiffMode} options={diffOptions} onOptions={onDiffOptions} />
              )}
              {shown.id === "keyboard" && <KeyboardSection />}
              {shown.id === "updates" && updates && <UpdatesSection updates={updates} />}
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
