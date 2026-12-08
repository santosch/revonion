import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { clampSidebar, SIDEBAR_WIDTH } from "../model/preferences";

/** How far one arrow key moves the border, in pixels. */
const STEP = 16;

/**
 * The border between the sidebar and the page, to drag: wider or narrower, within limits. Arrow
 * keys move it too; a double click puts it back.
 */
export function SidebarHandle({
  width,
  onResize,
  onDone,
}: {
  width: number;
  onResize: (width: number) => void;
  /** The drag (or key press) is over: time to remember the width. */
  onDone: (width: number) => void;
}) {
  const start = useRef<{ x: number; width: number } | null>(null);

  /** The width the pointer asks for, from where the drag started. */
  const dragged = (event: PointerEvent<HTMLDivElement>) =>
    start.current ? clampSidebar(start.current.width + event.clientX - start.current.x) : width;
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current) onResize(dragged(event));
  };
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const final = dragged(event);
    start.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    onResize(final);
    onDone(final);
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = event.key === "ArrowLeft" ? -STEP : event.key === "ArrowRight" ? STEP : 0;
    if (!by) return;
    // The review's own arrow keys don't apply here.
    event.preventDefault();
    event.stopPropagation();
    const next = clampSidebar(width + by);
    onResize(next);
    onDone(next);
  };

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a focusable separator is the ARIA pattern for a splitter
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_WIDTH.min}
      aria-valuemax={SIDEBAR_WIDTH.max}
      tabIndex={0}
      data-own-keys
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, width };
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => {
        onResize(SIDEBAR_WIDTH.default);
        onDone(SIDEBAR_WIDTH.default);
      }}
      onKeyDown={key}
      data-rv-tip="Drag to resize; double-click to reset"
      className="rv:relative rv:z-30 rv:-mx-[3px] rv:hidden rv:w-[7px] rv:shrink-0 rv:cursor-col-resize rv:touch-none rv:after:absolute rv:after:inset-y-0 rv:after:left-[3px] rv:after:w-px rv:after:transition-colors rv:hover:after:bg-accent rv:focus-visible:outline-none rv:focus-visible:after:bg-accent rv:lg:block"
    />
  );
}
