import { ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "../util";
import { EASE } from "./motion";

/** How tall a long text starts, in pixels. */
const CUT = 144;

/**
 * A text that may be long (a review's text, a bot's report): one that wouldn't fit starts cut
 * short, fading out, and slides open with "Show all". On a card's surface.
 */
export function LongText({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [all, setAll] = useState(false);
  // Long is what wouldn't fit, with some room to spare: cutting off a line or two hides nothing.
  useLayoutEffect(() => {
    setLong((inner.current?.scrollHeight ?? 0) > CUT + 48);
  }, [children]);
  const cut = long && !all;
  return (
    <div>
      <motion.div
        initial={false}
        animate={{ height: cut ? CUT : "auto" }}
        transition={EASE}
        className="rv:relative rv:overflow-hidden"
      >
        <div ref={inner}>{children}</div>
        <div
          className={cx(
            "rv:pointer-events-none rv:absolute rv:inset-x-0 rv:bottom-0 rv:h-14 rv:bg-linear-to-t rv:from-surface rv:transition-opacity rv:duration-200",
            cut ? "rv:opacity-100" : "rv:opacity-0"
          )}
          aria-hidden
        />
      </motion.div>
      {long && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((a) => !a)}
          className="rv:mt-1 rv:inline-flex rv:items-center rv:gap-1 rv:text-xs rv:text-muted rv:transition-colors rv:hover:text-fg"
        >
          {all ? "Show less" : "Show all"}
          <ChevronDown className={cx("rv:size-3.5 rv:transition-transform", all && "rv:rotate-180")} aria-hidden />
        </button>
      )}
    </div>
  );
}
