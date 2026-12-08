import type { Usage } from "@revonion/schema";
import type { ReactNode } from "react";
import type { LineUsages } from "./line-usages";
import { cx, plural } from "../util";

// Where what the PR declares is used across the repository: its name underlined where it is
// declared, how often it is used on hover, and the places under its line on a click.

/**
 * A declared name, in its line: underlined with dots, saying on hover how often it is used, and
 * listing the places when clicked. A name used nowhere has a wavy underline and nothing to list.
 */
export function UsageName({
  usage,
  open,
  onToggle,
  children,
}: {
  usage: Usage;
  open: boolean;
  onToggle: () => void;
  /** The name, as the line shows it. */
  children: ReactNode;
}) {
  const underline = "rv:underline rv:underline-offset-[3px] rv:decoration-from-font";
  if (usage.count === 0) {
    return (
      <span
        title="Not used anywhere: its name isn't found anywhere else in the repository at the PR's head"
        className={cx(underline, "rv:decoration-routine rv:decoration-wavy")}
      >
        {children}
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      title={`Used ${usage.count}× in ${plural(usage.files, "file")}: ${open ? "hide" : "show"} the places`}
      className={cx(
        underline,
        "rv:inline rv:p-0 rv:whitespace-pre rv:decoration-dotted rv:transition-colors rv:hover:decoration-accent",
        open ? "rv:decoration-accent" : "rv:decoration-subtle"
      )}
    >
      {children}
    </button>
  );
}

/** The places that name a declaration, each a link to its line on GitHub. */
export function UsageList({ usage, link }: { usage: Usage; link: LineUsages["link"] }) {
  const more = usage.count - usage.places.length;
  return (
    <div className="rv:space-y-1.5 rv:text-xs">
      <p className="rv:text-muted">
        <span className="rv:font-mono rv:text-fg">{usage.name}</span> is named on {plural(usage.count, "line")} in{" "}
        {plural(usage.files, "file")} besides its declaration:
      </p>
      <ul className="rv:space-y-0.5 rv:font-mono">
        {usage.places.map((place) => (
          <li key={`${place.path}:${place.line}`}>
            <a
              href={link(place)}
              target="_blank"
              rel="noreferrer"
              title={`${place.path}:${place.line}`}
              className="rv:block rv:truncate rv:text-subtle rv:transition-colors rv:hover:text-accent rv:hover:underline"
            >
              {place.path}:{place.line}
            </a>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="rv:text-muted">and {plural(more, "more line")}.</p>}
    </div>
  );
}
