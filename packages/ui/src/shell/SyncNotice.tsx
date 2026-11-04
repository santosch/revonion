import { CloudOff, FileClock, MessageSquareWarning, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { EASE } from "../primitives/motion";
import { useReview } from "../state/context";
import { cx, plural } from "../util";

/** A quiet icon in the top bar; pressing it says what it's about. */
function Notice({
  icon: Icon,
  label,
  text,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  text: string;
  tone: "needs" | "muted";
}) {
  const [open, setOpen] = useState(false);
  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={EASE}
      className={cx(
        "or:flex or:min-w-0 or:items-center or:gap-1.5 or:text-xs",
        tone === "needs" ? "or:text-needs-text" : "or:text-muted"
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={label}
        title={text}
        className={cx(
          "or:flex or:rounded-md or:p-1 or:transition-colors",
          tone === "needs" ? "or:hover:bg-needs-soft" : "or:hover:bg-sunken"
        )}
      >
        <Icon className="or:size-4" aria-hidden />
      </button>
      {open && (
        <span role="status" className="or:max-w-80 or:truncate" title={text}>
          {text}
        </span>
      )}
    </motion.span>
  );
}

/** Signs of what isn't in step with GitHub: a failing sync, and files that changed after the review. */
export function SyncNotice() {
  const { sync, github } = useReview();
  const changed = sync.state === "off" ? [] : sync.changedSince;
  return (
    <AnimatePresence initial={false}>
      {sync.state === "failed" && (
        <Notice
          key="failed"
          icon={CloudOff}
          tone="needs"
          label="Viewed files aren't synced with GitHub"
          text={`Not synced with GitHub: ${sync.error}`}
        />
      )}
      {github.error && (
        <Notice
          key="github"
          icon={MessageSquareWarning}
          tone="needs"
          label="Comments aren't synced with GitHub"
          text={`Comments not synced with GitHub: ${github.error}`}
        />
      )}
      {changed.length > 0 && (
        <Notice
          key="changed"
          icon={FileClock}
          tone="muted"
          label="Files changed after the reviewed commit"
          text={`${plural(changed.length, "file")} changed after the reviewed commit, so ${changed.length === 1 ? "it stays" : "they stay"} unticked on GitHub: ${changed.join(", ")}`}
        />
      )}
    </AnimatePresence>
  );
}
