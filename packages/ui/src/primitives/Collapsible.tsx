import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { UNFOLD } from "./motion";

/**
 * What shows while `open`, sliding open and shut. What is open when the page comes up shows at
 * once; only opening and closing it later moves.
 */
export function Collapsible({
  open,
  className,
  children,
}: {
  open: boolean;
  /** For the content inside the moving part (padding and spacing belong there, not outside). */
  className?: string;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div {...UNFOLD} className="rv:overflow-y-clip">
          <div className={className}>{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
