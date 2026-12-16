import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "../util";
import { ScrollMarks } from "./ScrollMarks";

/**
 * A modal dialog on the native <dialog> element: focus trap and Escape for free. "full" fills the
 * window, for content that needs all the room (a whole file, a diagram), with the marks of what is in
 * it next to its scrollbar (warnings, comments); "stage" is "full" without
 * scrolling or padding, for content that places itself (pan and zoom).
 */
export function Dialog({
  open,
  onClose,
  title,
  size = "small",
  actions,
  onKeyDown,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  size?: "small" | "full" | "stage";
  /** Controls in the title bar, before the close button. */
  actions?: ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Closing goes through the dialog itself, whose close event tells the owner once.
  const close = () => ref.current?.close();

  // Before the first paint, so what's inside can measure itself in the open dialog.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if (event.target === ref.current) close(); // a click on the backdrop
      }}
      className={cx(
        "rv:max-h-none rv:max-w-none rv:border-0 rv:bg-canvas rv:p-0 rv:text-fg rv:backdrop:bg-black/40",
        // Fades in, backdrop included; its content leaves with it at once.
        "rv:transition-opacity rv:duration-150 rv:starting:open:opacity-0",
        "rv:backdrop:transition-opacity rv:backdrop:duration-150 rv:starting:open:backdrop:opacity-0",
        size === "small"
          ? "rv:m-auto rv:w-[min(92vw,480px)] rv:rounded-xl rv:shadow-2xl"
          : "rv:inset-0 rv:m-0 rv:h-full rv:w-full"
      )}
    >
      {open && (
        <div className="rv:flex rv:h-full rv:flex-col">
          <div className="rv:flex rv:h-12 rv:shrink-0 rv:items-center rv:justify-between rv:gap-4 rv:border-b rv:border-line rv:pr-3 rv:pl-6">
            <h2 id={titleId} className="rv:min-w-0 rv:truncate rv:text-[15px] rv:font-semibold">
              {title}
            </h2>
            <div className="rv:flex rv:shrink-0 rv:items-center rv:gap-1">
              {actions}
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="rv:rounded-md rv:p-1.5 rv:text-muted rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg"
              >
                <X className="rv:size-4" aria-hidden />
              </button>
            </div>
          </div>
          {size === "full" ? (
            // What it scrolls, and next to its scrollbar where in it the warnings and comments are.
            <div className="rv:relative rv:flex rv:min-h-0 rv:flex-1">
              <div ref={scroller} className="rv:min-w-0 rv:flex-1 rv:[scrollbar-gutter:stable] rv:overflow-auto">
                {children}
              </div>
              <ScrollMarks page={scroller} />
            </div>
          ) : (
            <div
              className={cx(
                "rv:min-h-0 rv:flex-1",
                size === "stage" ? "rv:relative rv:overflow-hidden" : "rv:[scrollbar-gutter:stable] rv:overflow-auto",
                size === "small" && "rv:p-6"
              )}
            >
              {children}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
