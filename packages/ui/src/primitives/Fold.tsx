import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cx } from "../util";
import { CARD } from "./layout";
import { Collapsible } from "./Collapsible";

/**
 * A card that sums up what would crowd the page, e.g. a long list, in one row: a click on it slides
 * the list open inside the card, under a hairline. What it holds lays itself out edge to edge
 * (rows with their own side padding, hairlines between them), so no box sits in a box.
 */
export function Fold({
  summary,
  icon,
  className,
  children,
}: {
  summary: ReactNode;
  icon?: ReactNode;
  /** The summary's tone, muted by default. */
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={CARD}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "rv:flex rv:w-full rv:items-center rv:gap-2.5 rv:px-4 rv:py-3 rv:text-left rv:text-[13.5px] rv:transition-colors rv:hover:bg-sunken/60 rv:hover:text-fg",
          className ?? "rv:text-muted"
        )}
      >
        {icon}
        <span className="rv:min-w-0 rv:flex-1">{summary}</span>
        <ChevronDown
          className={cx("rv:size-4 rv:shrink-0 rv:text-subtle rv:transition-transform", open && "rv:rotate-180")}
          aria-hidden
        />
      </button>
      <Collapsible open={open} className="rv:border-t rv:border-line">
        {children}
      </Collapsible>
    </div>
  );
}
