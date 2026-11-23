import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { dismissToast, useToasts, type Toast } from "../model/toasts";
import { cx } from "../util";
import { EASE } from "./motion";

const TONE: Record<Toast["tone"], { icon: typeof Info; className: string }> = {
  error: { icon: CircleAlert, className: "rv:text-needs-text" },
  done: { icon: CircleCheck, className: "rv:text-approve-text" },
  info: { icon: Info, className: "rv:text-accent" },
};

/**
 * The messages, in the bottom right corner above the bottom bar, newest at the bottom. Put one in
 * each screen (inside `.rv-root`, for its colours).
 */
export function Toasts() {
  const toasts = useToasts();
  return (
    <div
      className="rv:pointer-events-none rv:fixed rv:right-4 rv:bottom-20 rv:z-50 rv:flex rv:w-96 rv:max-w-[calc(100vw-2rem)] rv:flex-col rv:gap-2"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const { icon: Icon, className } = TONE[toast.tone];
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              transition={EASE}
              role={toast.tone === "error" ? "alert" : "status"}
              className="rv:pointer-events-auto rv:flex rv:gap-3 rv:rounded-lg rv:bg-surface rv:p-3.5 rv:shadow-lg rv:ring-1 rv:ring-line-strong"
            >
              <Icon className={cx("rv:mt-px rv:size-4.5 rv:shrink-0", className)} aria-hidden />
              <div className="rv:min-w-0 rv:flex-1 rv:space-y-1">
                <p className="rv:text-[13.5px] rv:leading-snug rv:font-semibold">{toast.title}</p>
                {toast.text && (
                  <p className="rv:text-[13px] rv:leading-snug rv:break-words rv:text-muted">{toast.text}</p>
                )}
                {toast.action && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.action!.run();
                      dismissToast(toast.id);
                    }}
                    className="rv:pt-1 rv:text-[13px] rv:font-medium rv:text-accent rv:hover:underline"
                  >
                    {toast.action.label}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Close"
                className="rv:-m-1 rv:flex rv:size-6 rv:shrink-0 rv:items-center rv:justify-center rv:rounded-md rv:text-subtle rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg"
              >
                <X className="rv:size-3.5" aria-hidden />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
