import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * An element's width, kept up to date as it resizes; null until measured. Measured before the
 * first paint, so a layout chosen by width doesn't flash.
 */
export function useWidth(element: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const target = element.current;
    if (!target) return;
    setWidth(target.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? null));
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return width;
}
