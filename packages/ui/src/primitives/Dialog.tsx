import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "../util";

/**
 * A modal dialog on the native <dialog> element: focus trap and Escape for free. "full" fills the
 * window, for content that needs all the room (a whole file, a diagram); "stage" is "full" without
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
        "or:max-h-none or:max-w-none or:border-0 or:bg-canvas or:p-0 or:text-fg or:backdrop:bg-black/40",
        // Fades in, backdrop included; its content leaves with it at once.
        "or:transition-opacity or:duration-150 or:starting:open:opacity-0",
        "or:backdrop:transition-opacity or:backdrop:duration-150 or:starting:open:backdrop:opacity-0",
        size === "small"
          ? "or:m-auto or:w-[min(92vw,480px)] or:rounded-xl or:shadow-2xl"
          : "or:inset-0 or:m-0 or:h-full or:w-full"
      )}
    >
      {open && (
        <div className="or:flex or:h-full or:flex-col">
          <div className="or:flex or:h-12 or:shrink-0 or:items-center or:justify-between or:gap-4 or:border-b or:border-line or:pr-3 or:pl-6">
            <h2 id={titleId} className="or:min-w-0 or:truncate or:text-[15px] or:font-semibold">
              {title}
            </h2>
            <div className="or:flex or:shrink-0 or:items-center or:gap-1">
              {actions}
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="or:rounded-md or:p-1.5 or:text-muted or:transition-colors or:hover:bg-sunken or:hover:text-fg"
              >
                <X className="or:size-4" aria-hidden />
              </button>
            </div>
          </div>
          <div
            className={cx(
              "or:min-h-0 or:flex-1",
              size === "stage" ? "or:relative or:overflow-hidden" : "or:overflow-auto",
              size === "small" && "or:p-6"
            )}
          >
            {children}
          </div>
        </div>
      )}
    </dialog>
  );
}
