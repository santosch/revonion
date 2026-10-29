import { CloudOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { EASE } from "../primitives/motion";
import { useReview } from "../state/context";

/** A quiet sign that viewed files aren't synced with GitHub; pressing it says why. */
export function SyncNotice() {
  const { sync } = useReview();
  const [open, setOpen] = useState(false);
  return (
    <AnimatePresence initial={false}>
      {sync.state === "failed" && (
        <motion.span
          key="sync-failed"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={EASE}
          className="or:flex or:min-w-0 or:items-center or:gap-1.5 or:text-xs or:text-needs-text"
        >
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label="Viewed files aren't synced with GitHub"
            title={sync.error}
            className="or:flex or:rounded-md or:p-1 or:transition-colors or:hover:bg-needs-soft"
          >
            <CloudOff className="or:size-4" aria-hidden />
          </button>
          {open && (
            <span role="status" className="or:max-w-80 or:truncate" title={sync.error}>
              Not synced with GitHub: {sync.error}
            </span>
          )}
        </motion.span>
      )}
    </AnimatePresence>
  );
}
