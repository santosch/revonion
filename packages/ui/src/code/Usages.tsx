import type { Usage } from "@revonion/schema";
import type { ReactNode } from "react";
import type { LineUsages } from "./line-usages";
import { usageSummary } from "./usage-summary";
import { cx, plural } from "../util";

// Where what the PR declares is used across the repository: its name underlined where it is
// declared, how often it is used on hover, and the places under its line on a click.

/**
 * A declared name, in its line: underlined with dots, saying on hover how often it is used (the
 * code view's tooltip, by `name`), and listing the places when clicked. A name used nowhere has a
 * wavy underline and nothing to list.
 */
export function UsageName({
  usage,
  open,
  onToggle,
  name,
  definition,
  children,
}: {
  usage: Usage;
  open: boolean;
  onToggle: () => void;
  /** Where the name is ("line:column"), for the code view's tooltip. */
  name: string;
  /** Whether a language server knows where it is declared (Ctrl/Cmd-click goes there). */
  definition: boolean;
  /** The name, as the line shows it. */
  children: ReactNode;
}) {
  const underline = "rv:underline rv:underline-offset-[3px] rv:decoration-from-font";
  const data = { "data-rv-name": name, "data-rv-usage": usage.line, "data-rv-def": definition ? "" : undefined };
  if (usage.count === 0) {
    return (
      <span {...data} className={cx(underline, "rv:decoration-routine rv:decoration-wavy")}>
        {children}
        {/* What the wavy line says, for screen readers; left out of a copied selection. */}
        <span className="rv:sr-only rv:select-none"> ({usageSummary(usage)})</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      {...data}
      aria-expanded={open}
      aria-label={`${usage.name}: ${usageSummary(usage)}`}
      onClick={onToggle}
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
        <span className="rv:font-mono rv:text-fg">{usage.name}</span>{" "}
        {usage.exact ? `is used ${usage.count}×` : `is named on ${plural(usage.count, "line")}`} in{" "}
        {plural(usage.files, "file")} besides its declaration:
      </p>
      <ul className="rv:space-y-0.5 rv:font-mono">
        {usage.places.map((place) => (
          <li key={`${place.path}:${place.line}`}>
            <a
              href={link(place)}
              target="_blank"
              rel="noreferrer"
              data-rv-tip={`${place.path}:${place.line}`}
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
