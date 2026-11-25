import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { cx } from "../util";
import { EASE } from "./motion";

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
    <div className="rv:overflow-hidden rv:rounded-lg rv:border rv:border-line rv:bg-surface">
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
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={EASE}
            className="rv:overflow-hidden"
          >
            <div className="rv:border-t rv:border-line">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
