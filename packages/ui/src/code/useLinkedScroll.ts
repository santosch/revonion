import { useCallback, useEffect, useRef } from "react";

/** The property the code cells shift by: how far the code is scrolled sideways. */
export const SCROLL_X = "--or-scroll-x";

/**
 * Sideways scrolling shared by every code column of a view: each column has its own scrollbar,
 * they all move together, and the code cells follow via `SCROLL_X`. Horizontal wheel and trackpad
 * gestures over the code scroll it too. Line numbers stay in place.
 *
 * Nothing here reads or sets a scroll position while the view renders: that would make the browser
 * lay out the page on the spot, once per view.
 */
export function useLinkedScroll() {
  const view = useRef<HTMLDivElement>(null);
  const scrollers = useRef(new Set<HTMLDivElement>());
  const position = useRef(0);

  const scrollTo = useCallback((x: number) => {
    position.current = x;
    view.current?.style.setProperty(SCROLL_X, `${x}px`);
    for (const scroller of scrollers.current) if (scroller.scrollLeft !== x) scroller.scrollLeft = x;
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
    };
  }, []);

  return { view, scroller, scrollTo };
}
