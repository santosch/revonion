import { CloudOff, FileClock, MessageSquareWarning, SaveOff, type LucideIcon } from "lucide-react";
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
  startOpen = false,
}: {
  icon: LucideIcon;
  label: string;
  text: string;
  tone: "needs" | "muted";
  /** Says what it's about from the start: for what the reviewer must know at once. */
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={EASE}
      className={cx(
        "rv:flex rv:min-w-0 rv:items-center rv:gap-1.5 rv:text-xs",
        tone === "needs" ? "rv:text-needs-text" : "rv:text-muted"
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={label}
        data-rv-tip={text}
        className={cx(
          "rv:flex rv:rounded-md rv:p-1 rv:transition-colors",
          tone === "needs" ? "rv:hover:bg-needs-soft" : "rv:hover:bg-sunken"
        )}
      >
        <Icon className="rv:size-4" aria-hidden />
      </button>
      {open && (
        <span role="status" className="rv:max-w-80 rv:truncate" data-rv-tip={text}>
          {text}
        </span>
      )}
    </motion.span>
  );
}

/**
 * Signs of what isn't in step: answers that aren't saved (said at once), a failing sync with
 * GitHub, and files that changed after the review.
 */
export function SyncNotice() {
  const sync = useReview((s) => s.sync);
  const github = useReview((s) => s.github);
  const unsaved = useReview((s) => s.unsaved);
  const changed = sync.state === "off" ? [] : sync.changedSince;
  return (
    <AnimatePresence initial={false}>
      {unsaved && (
        <Notice
          key="unsaved"
          icon={SaveOff}
          tone="needs"
          startOpen
          label="Your answers aren't saved"
          text={`Not saved: ${unsaved.error}. ${unsaved.kept ? "Kept in this browser, and saved as soon as it works again." : "Trying again; keep this window open."}`}
        />
      )}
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
