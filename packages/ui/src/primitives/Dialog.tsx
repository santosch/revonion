import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/** A modal dialog on the native <dialog> element: focus trap and Escape for free. */
export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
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
      className="or:m-auto or:w-[min(92vw,480px)] or:rounded-xl or:bg-surface or:p-0 or:text-fg or:shadow-xl or:backdrop:bg-black/30"
    >
      <div className="or:space-y-4 or:p-6">
        <div className="or:flex or:items-center or:justify-between">
          <h2 className="or:text-base or:font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="or:rounded or:p-1 or:text-muted or:hover:text-fg"
          >
            <X className="or:size-4" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
