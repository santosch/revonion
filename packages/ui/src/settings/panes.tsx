import type { Person } from "@revonion/schema";
import { ExternalLink, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import type { DiffMode, DiffOptions } from "../model/preferences";
import { SHORTCUT_HELP } from "../model/shortcuts";
import { Avatar } from "../primitives/Avatar";
import { Kbd } from "../primitives/Kbd";
import { DiffOptionsList } from "../review/DiffOptionsList";
import { cx } from "../util";

// The settings' parts that every place shows the same way: a group of settings, a fact as a row,
// and the sections a review has (the account, the diff, the keyboard).

/** A group of settings: what it is, what it does, then its controls. */
export function Setting({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="rv:space-y-3 rv:border-b rv:border-line rv:py-6 rv:first:pt-0 rv:last:border-b-0">
      <div className="rv:space-y-1">
        <h3 className="rv:text-[14px] rv:font-semibold">{title}</h3>
        {text && <p className="rv:text-[13px] rv:leading-relaxed rv:text-muted">{text}</p>}
      </div>
      {children}
    </section>
  );
}

/** A fact as a row: what it is on the left, its value on the right. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rv:flex rv:flex-wrap rv:items-baseline rv:justify-between rv:gap-x-6 rv:gap-y-1 rv:border-b rv:border-line rv:py-3 rv:text-[13px] rv:last:border-b-0">
      <dt className="rv:text-muted">{label}</dt>
      <dd className="rv:min-w-0 rv:text-right rv:break-all">{children}</dd>
    </div>
  );
}

/**
 * Who Revonion acts as on GitHub: the picture, the name, the login linking to GitHub, a line under
 * it, and facts below (`children`, a list of `Fact`).
 */
export function Account({
  who,
  name,
  note,
  children,
}: {
  who: (Person & { url?: string }) | null;
  name?: string | undefined;
  /** Under the login: where the account comes from, or why there is none. */
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="rv:space-y-6">
      <div className="rv:flex rv:items-center rv:gap-4">
        {who ? (
          <Avatar who={who} size={64} />
        ) : (
          <span className="rv:flex rv:size-16 rv:items-center rv:justify-center rv:rounded-full rv:bg-sunken rv:text-subtle">
            <UserRound className="rv:size-7" aria-hidden />
          </span>
        )}
        <div className="rv:min-w-0 rv:space-y-0.5">
          <p className="rv:truncate rv:text-[18px] rv:font-semibold">
            {who ? (name ?? who.login) : "No GitHub account"}
          </p>
          {who && (
            <a
              href={who.url ?? `https://github.com/${who.login}`}
              target="_blank"
              rel="noreferrer"
              className="rv:inline-flex rv:items-center rv:gap-1 rv:text-[13px] rv:text-accent rv:hover:underline"
            >
              @{who.login} <ExternalLink className="rv:size-3" aria-hidden />
            </a>
          )}
          {note && <div className="rv:text-[12px] rv:leading-snug rv:text-subtle">{note}</div>}
        </div>
      </div>
      {children && <dl>{children}</dl>}
    </div>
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
      className={cx(
        "rv:block rv:h-1.5 rv:rounded-full",
        tone === "del" ? "rv:bg-del/70" : tone === "add" ? "rv:bg-add/70" : "rv:bg-line-strong"
      )}
      style={{ width }}
    />
  );
  const row = (tone: "del" | "add") => (tone === "del" ? "rv:bg-del-soft" : "rv:bg-add-soft");
  if (mode === "split") {
    return (
      <span className="rv:grid rv:h-20 rv:grid-cols-2 rv:gap-px rv:overflow-hidden rv:rounded-md rv:bg-line rv:text-left">
        {(["old", "new"] as const).map((side) => (
          <span key={side} className="rv:flex rv:flex-col rv:gap-1 rv:bg-canvas rv:py-2">
            <span className="rv:px-2">{line("ctx", "70%")}</span>
            <span className={cx("rv:px-2 rv:py-0.5", row(side === "old" ? "del" : "add"))}>
              {line(side === "old" ? "del" : "add", "60%")}
            </span>
            <span className="rv:px-2">{line("ctx", "45%")}</span>
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="rv:flex rv:h-20 rv:flex-col rv:gap-1 rv:overflow-hidden rv:rounded-md rv:bg-canvas rv:py-2 rv:ring-1 rv:ring-line">
      <span className="rv:px-2">{line("ctx", "45%")}</span>
      <span className={cx("rv:px-2 rv:py-0.5", row("del"))}>{line("del", "40%")}</span>
      <span className={cx("rv:px-2 rv:py-0.5", row("add"))}>{line("add", "50%")}</span>
      <span className="rv:px-2">{line("ctx", "30%")}</span>
    </span>
  );
}

/** The diff's settings: its layout, and what it leaves out or folds. */
export function DiffSettings({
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
        <div role="radiogroup" aria-label="Diff layout" className="rv:grid rv:grid-cols-2 rv:gap-3">
          {LAYOUTS.map(({ value, label, text }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => onMode(value)}
              className={cx(
                "rv:space-y-2 rv:rounded-lg rv:p-1.5 rv:text-left rv:transition",
                mode === value ? "rv:ring-2 rv:ring-accent" : "rv:ring-1 rv:ring-line-strong rv:hover:ring-subtle"
              )}
            >
              <LayoutPreview mode={value} />
              <span className="rv:block rv:space-y-0.5 rv:px-1 rv:pb-0.5">
                <span className="rv:block rv:text-[13px] rv:font-medium">{label}</span>
                <span className="rv:block rv:text-[12px] rv:leading-snug rv:text-muted">{text}</span>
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

/** Every shortcut of a review. */
export function KeyboardSettings() {
  return (
    <dl>
      {SHORTCUT_HELP.map((entry) => (
        <div
          key={entry.label}
          className="rv:flex rv:items-center rv:justify-between rv:gap-6 rv:border-b rv:border-line rv:py-2.5 rv:text-[13px] rv:last:border-b-0"
        >
          <dt>{entry.label}</dt>
          <dd className="rv:flex rv:shrink-0 rv:gap-1">
            {entry.keys.map((key) =>
              key === "…" ? (
                <span key={key} className="rv:text-subtle">
                  …
                </span>
              ) : (
                <Kbd key={key}>{key}</Kbd>
              )
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
