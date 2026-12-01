import { SlidersHorizontal } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { EASE } from "../primitives/motion";
import { DiffOptionsList } from "../review/DiffOptionsList";
import { useReview } from "../state/context";
import { cx } from "../util";

/**
 * What the diff does to make less to read, where the review keeps it itself (no host settings for
 * it): a quiet icon in the top bar opens the switches in a panel under it.
 */
export function DiffMenu() {
  const { diffOptions, setDiffOptions, diffOptionsHere } = useReview();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // A click elsewhere or Escape closes it.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  if (!diffOptionsHere) return null;
  return (
    <div ref={box} className="rv:relative rv:flex">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="The diff's settings"
        title="The diff's settings"
        className={cx(
          "rv:flex rv:size-7 rv:items-center rv:justify-center rv:rounded-md rv:transition-colors",
          open ? "rv:bg-sunken rv:text-fg" : "rv:text-muted rv:hover:bg-sunken rv:hover:text-fg"
        )}
      >
        <SlidersHorizontal className="rv:size-4" aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="The diff's settings"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={EASE}
            className="rv:absolute rv:top-full rv:right-0 rv:z-50 rv:mt-2 rv:w-96 rv:rounded-lg rv:border rv:border-line rv:bg-surface rv:p-4 rv:shadow-lg"
          >
            <DiffOptionsList options={diffOptions} onChange={setDiffOptions} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
