import { useEffect, useState, type RefObject } from "react";

/** An element's width, kept up to date as it resizes; null until measured. */
export function useWidth(element: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const target = element.current;
    if (!target || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? null));
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return width;
}
