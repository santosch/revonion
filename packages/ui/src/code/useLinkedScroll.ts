import { useCallback, useEffect, useMemo, useRef, type UIEvent } from "react";

/** The property the code cells shift by where the browser has no scroll timelines. */
export const SCROLL_X = "--rv-scroll-x";
/** How far the first scrollbar can scroll: the length of the shift its timeline drives. */
const SCROLL_RANGE = "--rv-diff-range";

/**
 * Whether the browser moves the code itself, along a scroll timeline (see `.rv-diff-shifted` in
 * styles.css). Elsewhere every scroll step sets `SCROLL_X`, which every code cell reads.
 */
const TIMELINES = typeof CSS !== "undefined" && CSS.supports?.("animation-timeline: --rv-diff-x") === true;

/**
 * Sideways scrolling shared by every code column of a view: each column has its own scrollbar,
 * they all move together, and the code cells follow (the view carries `rv-diff-view`, the first
 * scrollbar `rv-diff-bar`, the code `rv-diff-shifted`). Horizontal wheel and trackpad gestures over
 * the code scroll it too. Line numbers stay in place.
 *
 * Nothing here reads or sets a scroll position while the view renders: that would make the browser
 * lay out the page on the spot, once per view.
 */
export function useLinkedScroll() {
  const view = useRef<HTMLDivElement>(null);
  const scrollers = useRef(new Set<HTMLDivElement>());
  const position = useRef(0);
  // Bars set to follow another, and where to: their next scroll event is that echo, not the reader.
  const following = useRef(new Map<HTMLDivElement, number>());

  const onScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    const bar = event.currentTarget;
    const x = bar.scrollLeft;
    const expected = following.current.get(bar);
    if (expected !== undefined) {
      following.current.delete(bar);
      if (Math.abs(x - expected) <= 1) return;
    }
    position.current = x;
    if (!TIMELINES) view.current?.style.setProperty(SCROLL_X, `${x}px`);
    for (const other of scrollers.current) {
      if (other === bar || Math.abs(other.scrollLeft - x) <= 1) continue;
      following.current.set(other, x);
      other.scrollLeft = x;
    }
  }, []);

  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      const dx = (event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX) * scale;
      if (dx === 0 || (!event.shiftKey && Math.abs(dx) < Math.abs(event.deltaY) * scale)) return;
      const [scroller] = scrollers.current;
      if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
      event.preventDefault();
      scroller.scrollLeft += dx;
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  /** Ref callback for a column's scrollbar; a new one starts where the others are. */
  const scroller = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    scrollers.current.add(element);
    if (position.current !== 0) element.scrollLeft = position.current;
    return () => {
      scrollers.current.delete(element);
      following.current.delete(element);
    };
  }, []);

  /** Ref callback for the first column's scrollbar, whose timeline moves the code: its range is kept measured. */
  const timeline = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      const forget = scroller(element);
      if (!TIMELINES || typeof ResizeObserver === "undefined") return forget;
      // The bar's width and its content's (the widest line) both change the range.
      const observer = new ResizeObserver(() => {
        view.current?.style.setProperty(SCROLL_RANGE, `${element.scrollWidth - element.clientWidth}px`);
      });
      observer.observe(element);
      if (element.firstElementChild) observer.observe(element.firstElementChild);
      return () => {
        observer.disconnect();
        forget?.();
      };
    },
    [scroller]
  );

  return useMemo(() => ({ view, scroller, timeline, onScroll }), [scroller, timeline, onScroll]);
}
