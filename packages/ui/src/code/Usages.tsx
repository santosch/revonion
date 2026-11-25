import type { Usage } from "@revonion/schema";
import type { LineUsages } from "./line-usages";
import { cx, plural } from "../util";

// Where what the PR declares is used across the repository: a chip after the declaration, and the
// places under its line when the chip is pressed.

/** After a declaration: how often it is used; nowhere stands out. */
export function UsageChip({ usage, open, onToggle }: { usage: Usage; open: boolean; onToggle: () => void }) {
  const unused = usage.count === 0;
  return (
    <button
      type="button"
      aria-expanded={unused ? undefined : open}
      onClick={unused ? undefined : onToggle}
      title={
        unused
          ? "Its name isn't found anywhere else in the repository at the PR's head"
          : "Lines that name it across the repository at the PR's head"
      }
      className={cx(
        "rv:rounded rv:px-1.5 rv:font-sans rv:text-[11px] rv:leading-4 rv:select-none",
        unused
          ? "rv:cursor-default rv:bg-routine-soft rv:text-routine-text"
          : "rv:bg-sunken rv:text-muted rv:transition-colors rv:hover:bg-accent-soft rv:hover:text-accent",
        open && "rv:bg-accent-soft rv:text-accent"
      )}
    >
      {unused ? "not used anywhere" : `used ${usage.count}× in ${plural(usage.files, "file")}`}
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
