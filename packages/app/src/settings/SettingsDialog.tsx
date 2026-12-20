import type { Agent, Profile, Runner, WritingStyle } from "@revonion/schema";
import {
  Account,
  ago,
  DiffSettings,
  Fact,
  KeyboardSettings,
  REVIEW_PANES,
  Setting,
  SettingsWindow,
  when,
  type DiffMode,
  type DiffOptions,
  type SettingsPane,
  Tag,
} from "@revonion/ui";
import {
  Check,
  CircleArrowUp,
  CircleHelp,
  LoaderCircle,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Sparkles,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { loadProfile } from "../local-server";
import type { Theme } from "../theme";
import { button } from "../styles";
import type { GenerationSettings } from "./generation";
import type { SettingsSection } from "./sections";
import type { Updates } from "./updates";

// Revonion's settings in one window: who it acts as on GitHub, how new reviews are made, how it
// looks, and its keyboard shortcuts. A list of sections on the left, the chosen one on the right.

/** The sections only the app has; the profile, the diff and the keyboard are a review's too (REVIEW_PANES). */
const APP_PANES = {
  generation: {
    label: "Generation",
    icon: Sparkles,
    text: "How new reviews and new rounds are made. Reviews made already stay as they are.",
  },
  appearance: { label: "Appearance", icon: Palette, text: "How Revonion looks on this computer." },
  updates: { label: "Updates", icon: CircleArrowUp, text: "Whether a newer Revonion is out, and how to update to it." },
};

interface Choice<T> {
  value: T;
  label: string;
  text: string;
  /** A small label next to the name, e.g. for what hasn't been tried on a real repository yet. */
  tag?: { label: string; tip: string };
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
    tag: { label: "Untested", tip: "Built and tested against a faked GitHub, not yet run on a real repository" },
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
            <span className="flex items-center gap-2 text-[13.5px] font-medium">
              {choice.label}
              {choice.tag && (
                <Tag tone="neutral" title={choice.tag.tip}>
                  {choice.tag.label}
                </Tag>
              )}
            </span>
            <span className="block text-[12.5px] leading-snug text-(--rv-muted)">{choice.text}</span>
          </span>
        </label>
      ))}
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
    <Account
      who={github}
      name={github?.name ?? undefined}
      note={
        <>
          {!github && <span className="block text-[13px] text-(--rv-needs-text)">{profile.error}</span>}
          {TOKEN_FROM[profile.token]}
        </>
      }
    >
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
    </Account>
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
              </a>
            </Fact>
          )}
          <Fact label="Checked">
            <span data-rv-tip={when(status.checkedAt)}>{ago(status.checkedAt)}</span>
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
                <span className="shrink-0 text-[12px] text-(--rv-subtle)" data-rv-tip={when(change.date)}>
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

interface Props {
  /** The section shown; null closes the window. */
  section: SettingsSection | null;
  onSection: (section: SettingsSection | null) => void;
  /** The sections listed, where only some make sense (a review's); all of them without it. */
  only?: SettingsSection[] | undefined;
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

/** The app's settings, in the window every place shares. */
export function SettingsDialog({
  section,
  onSection,
  only,
  theme,
  onTheme,
  diffMode,
  onDiffMode,
  diffOptions,
  onDiffOptions,
  generation,
  updates,
}: Props) {
  const panes: (SettingsPane<SettingsSection> | null)[] = [
    { id: "profile", ...REVIEW_PANES.profile, content: <ProfileSection /> },
    generation
      ? { id: "generation", ...APP_PANES.generation, content: <GenerationSection settings={generation} /> }
      : null,
    { id: "appearance", ...APP_PANES.appearance, content: <AppearanceSection theme={theme} onTheme={onTheme} /> },
    {
      id: "diff",
      ...REVIEW_PANES.diff,
      content: <DiffSettings mode={diffMode} onMode={onDiffMode} options={diffOptions} onOptions={onDiffOptions} />,
    },
    { id: "keyboard", ...REVIEW_PANES.keyboard, content: <KeyboardSettings /> },
    updates
      ? {
          id: "updates",
          ...APP_PANES.updates,
          ...(updates.status?.available ? { dot: "A newer Revonion is out" } : {}),
          content: <UpdatesSection updates={updates} />,
        }
      : null,
  ];
  return (
    <SettingsWindow
      shown={section}
      onShow={onSection}
      theme={theme}
      panes={panes.filter((p): p is SettingsPane<SettingsSection> => p !== null && (!only || only.includes(p.id)))}
    />
  );
}
