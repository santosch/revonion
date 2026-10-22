import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "../util";

/**
 * A modal dialog on the native <dialog> element: focus trap and Escape for free. "full" fills the
 * window, for content that needs all the room (a whole file).
 */
export function Dialog({
  open,
  onClose,
  title,
  size = "small",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  size?: "small" | "full";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose(); // a click on the backdrop
      }}
      className={cx(
        "or:max-h-none or:max-w-none or:border-0 or:bg-canvas or:p-0 or:text-fg or:backdrop:bg-black/40",
        size === "full"
          ? "or:inset-0 or:m-0 or:h-full or:w-full"
          : "or:m-auto or:w-[min(92vw,480px)] or:rounded-xl or:shadow-2xl"
      )}
    >
      {open && (
        <div className="or:flex or:h-full or:flex-col">
          <div className="or:flex or:h-12 or:shrink-0 or:items-center or:justify-between or:gap-4 or:border-b or:border-line or:pr-3 or:pl-6">
            <h2 className="or:min-w-0 or:truncate or:text-[15px] or:font-semibold">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="or:rounded-md or:p-1.5 or:text-muted or:transition-colors or:hover:bg-sunken or:hover:text-fg"
            >
              <X className="or:size-4" aria-hidden />
            </button>
          </div>
          <div className={cx("or:min-h-0 or:flex-1 or:overflow-auto", size === "small" && "or:p-6")}>{children}</div>
        </div>
      )}
    </dialog>
  );
}
