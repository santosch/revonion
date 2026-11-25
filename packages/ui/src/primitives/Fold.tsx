import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { cx } from "../util";
import { EASE } from "./motion";

/**
 * One row that sums up what would crowd the page, e.g. a long list: a click opens it under the
 * row, sliding open.
 */
export function Fold({
  summary,
  icon,
  className,
  children,
}: {
  summary: ReactNode;
  icon?: ReactNode;
  /** The row's tone, muted by default. */
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "rv:flex rv:items-center rv:gap-2 rv:text-left rv:text-[13px] rv:transition-colors rv:hover:text-fg",
          className ?? "rv:text-muted"
        )}
      >
        {icon}
        <span className="rv:min-w-0">{summary}</span>
        <ChevronRight
          className={cx("rv:size-4 rv:shrink-0 rv:text-subtle rv:transition-transform", open && "rv:rotate-90")}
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
            <div className="rv:pt-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
