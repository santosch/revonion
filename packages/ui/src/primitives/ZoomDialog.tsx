import { Minus, Plus } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { fitView, panBy, wheelFactor, zoomAt, type Point, type View } from "./zoom";

/** How far a pointer moves before a press counts as dragging (and no longer as a click). */
const DRAG_THRESHOLD = 4;
/** Zoom per button press or key, and pan per arrow key in pixels. */
const ZOOM_STEP = 1.25;
const PAN_STEP = 80;

const sizeOf = (element: HTMLElement) => ({ width: element.offsetWidth, height: element.offsetHeight });

const ICON_BUTTON = "rv:rounded-md rv:p-1.5 rv:text-muted rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg";

/**
 * Content at its own size in a window-filling dialog, to pan and zoom: drag or scroll to move,
 * Ctrl+scroll or pinch to zoom, keys + − 0 and the arrows, and "Fit" to see all of it again.
 * It opens fitted to the window, at most `maxFit` times its own size.
 */
export function ZoomDialog({
  open,
  onClose,
  title,
  maxFit = 1,
  actions,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  maxFit?: number;
  /** More controls in the title bar, e.g. a link to the original. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  // Until the reviewer moves it, the view keeps fitting (e.g. when an image loads or the window resizes).
  const moved = useRef(false);
  const pointers = useRef(new Map<number, Point>());
  const dragged = useRef(false);
  const travel = useRef(0);

  const fit = () => {
    if (!frame.current || !content.current) return;
    moved.current = false;
    setView(fitView(sizeOf(content.current), sizeOf(frame.current), { maxScale: maxFit }));
  };
  const change = (next: (view: View) => View) => {
    moved.current = true;
    setView((current) => (current ? next(current) : current));
  };
  const centre = (): Point => ({
    x: (frame.current?.offsetWidth ?? 0) / 2,
    y: (frame.current?.offsetHeight ?? 0) / 2,
  });

  // Fit once both sizes are known, and again on resizing while the view is untouched.
  const refit = useEffectEvent(() => {
    if (!moved.current) fit();
  });
  // Before the first paint, so the dialog never shows the view it had when last closed. Focus goes
  // to the stage (the dialog is open by now), so the keys work at once and no button looks pressed.
  useLayoutEffect(() => {
    const targets = [frame.current, content.current].filter((t) => t !== null);
    if (!open || targets.length < 2) return;
    frame.current?.focus();
    moved.current = false;
    refit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => refit());
    for (const target of targets) observer.observe(target);
    return () => observer.disconnect();
  }, [open]);

  // The wheel needs a listener that may cancel scrolling the page, which React's can't.
  const onWheel = useEffectEvent((event: WheelEvent) => {
    const target = frame.current;
    if (!target) return;
    event.preventDefault();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
    const box = target.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      // Ctrl+scroll, and a pinch on a trackpad (which browsers report as Ctrl+wheel).
      const at = { x: event.clientX - box.left, y: event.clientY - box.top };
      change((v) => zoomAt(v, wheelFactor(event.deltaY * unit), at));
    } else {
      // Shift+scroll moves sideways where the browser doesn't already turn it into deltaX.
      const sideways = event.shiftKey && event.deltaX === 0;
      const dx = sideways ? event.deltaY : event.deltaX;
      const dy = sideways ? 0 : event.deltaY;
      change((v) => panBy(v, -dx * unit, -dy * unit));
    }
  });
  useEffect(() => {
    const target = frame.current;
    if (!open || !target) return;
    const listener = (event: WheelEvent) => onWheel(event);
    target.addEventListener("wheel", listener, { passive: false });
    return () => target.removeEventListener("wheel", listener);
  }, [open]);

  const local = (event: PointerEvent): Point => {
    const box = frame.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    pointers.current.set(event.pointerId, local(event));
    if (pointers.current.size === 1) {
      dragged.current = false;
      travel.current = 0;
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const now = local(event);
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, now);
    travel.current += Math.hypot(now.x - before.x, now.y - before.y);
    if (!dragged.current) {
      if (travel.current < DRAG_THRESHOLD) return;
      // Only now: capturing at the press would take the click from what was pressed.
      dragged.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (other) {
      // Two fingers: zoom by how far they spread, around the point between them, and move with it.
      const spread = Math.hypot(now.x - other.x, now.y - other.y);
      const factor = spread / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
      const mid = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 };
      change((v) => panBy(zoomAt(v, factor, mid), (now.x - before.x) / 2, (now.y - before.y) / 2));
    } else {
      change((v) => panBy(v, now.x - before.x, now.y - before.y));
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
  };

  const zoomBy = (factor: number) => change((v) => zoomAt(v, factor, centre()));

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const keys: Record<string, () => void> = {
      "+": () => zoomBy(ZOOM_STEP),
      "=": () => zoomBy(ZOOM_STEP),
      "-": () => zoomBy(1 / ZOOM_STEP),
      "0": fit,
      "ArrowLeft": () => change((v) => panBy(v, PAN_STEP, 0)),
      "ArrowRight": () => change((v) => panBy(v, -PAN_STEP, 0)),
      "ArrowUp": () => change((v) => panBy(v, 0, PAN_STEP)),
      "ArrowDown": () => change((v) => panBy(v, 0, -PAN_STEP)),
    };
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  const controls = (
    <>
      <button
        type="button"
        onClick={() => zoomBy(1 / ZOOM_STEP)}
        aria-label="Zoom out"
        data-rv-tip="Zoom out (−)"
        className={ICON_BUTTON}
      >
        <Minus className="rv:size-4" aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => change((v) => zoomAt(v, 1 / v.scale, centre()))}
        aria-label="Actual size"
        data-rv-tip="Actual size"
        className="rv:w-12 rv:rounded-md rv:py-1 rv:text-center rv:text-[13px] rv:text-muted rv:tabular-nums rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg"
      >
        {view ? `${Math.round(view.scale * 100)}%` : ""}
      </button>
      <button
        type="button"
        onClick={() => zoomBy(ZOOM_STEP)}
        aria-label="Zoom in"
        data-rv-tip="Zoom in (+)"
        className={ICON_BUTTON}
      >
        <Plus className="rv:size-4" aria-hidden />
      </button>
      <Button variant="quiet" size="sm" onClick={fit} data-rv-tip="Fit to the window (0)">
        Fit
      </Button>
      {actions && <span className="rv:mx-2 rv:h-5 rv:w-px rv:bg-line" aria-hidden />}
      {actions}
      <span className="rv:mx-2 rv:h-5 rv:w-px rv:bg-line" aria-hidden />
    </>
  );

  return (
    <Dialog open={open} onClose={onClose} title={title} size="stage" actions={controls} onKeyDown={onKeyDown}>
      <div
        ref={frame}
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(event) => {
          // The end of a drag isn't a click on what's under the pointer.
          if (!dragged.current) return;
          event.stopPropagation();
          event.preventDefault();
          dragged.current = false;
        }}
        className="rv:absolute rv:inset-0 rv:cursor-grab rv:touch-none rv:outline-none rv:select-none rv:active:cursor-grabbing"
      >
        <div
          ref={content}
          data-zoom-content
          style={{
            transform: view ? `translate(${view.x}px, ${view.y}px) scale(${view.scale})` : undefined,
            visibility: view ? undefined : "hidden",
          }}
          className="rv:absolute rv:top-0 rv:left-0 rv:w-max rv:origin-top-left"
        >
          {children}
        </div>
      </div>
    </Dialog>
  );
}
