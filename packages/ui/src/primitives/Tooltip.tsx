import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

/** The box itself, below `anchor` (above it when there's no room below), kept on screen. */
export function Tooltip({
  anchor,
  children,
  ref,
  onEnter,
  onLeave,
}: {
  anchor: HTMLElement;
  children: ReactNode;
  ref?: RefObject<HTMLDivElement | null>;
  onEnter?: () => void;
  onLeave?: () => void;
}) {
  const own = useRef<HTMLDivElement>(null);
  const box = ref ?? own;
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    // Shown anew for each anchor, so it comes above a dialog opened since it was last shown.
    // Browsers without popovers know neither the methods nor `:popover-open`.
    if (typeof element.showPopover === "function") {
      if (element.matches(":popover-open")) element.hidePopover();
      element.showPopover();
    }
    const place = () => {
      const at = anchor.getBoundingClientRect();
      const size = element.getBoundingClientRect();
      const below = at.bottom + 4;
      const top =
        below + size.height > window.innerHeight - 8 && at.top - 4 - size.height > 8 ? at.top - 4 - size.height : below;
      const left = Math.max(8, Math.min(at.left, window.innerWidth - size.width - 8));
      element.style.top = `${top}px`;
      element.style.left = `${left}px`;
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [anchor, box]);
  return (
    <div
      ref={box}
      popover="manual"
      role="tooltip"
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      className="rv:fixed rv:inset-auto rv:m-0 rv:max-h-[50vh] rv:max-w-[min(640px,calc(100vw-16px))] rv:overflow-auto rv:rounded-lg rv:border-0 rv:bg-surface rv:p-0 rv:text-fg rv:shadow-xl rv:ring-1 rv:ring-line-strong"
    >
      {children}
    </div>
  );
}
