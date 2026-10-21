import { useEffect, useState, type RefObject } from "react";

/**
 * Whether content `columns` monospace characters wide fits into `container`, kept up to date as it
 * resizes. Until measured (and when rendering on a server) it assumes it fits.
 */
export function useFitsInWidth(
  container: RefObject<HTMLElement | null>,
  probe: RefObject<HTMLElement | null>,
  columns: number,
  /** Horizontal padding inside the container, in pixels. */
  inset = 0
): boolean {
  const [fits, setFits] = useState(true);
  useEffect(() => {
    const element = container.current;
    const sample = probe.current;
    if (!element || !sample || typeof ResizeObserver === "undefined") return;
    // The probe holds ten characters in the code font.
    const measure = () => setFits(columns * (sample.getBoundingClientRect().width / 10) <= element.clientWidth - inset);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [container, probe, columns, inset]);
  return fits;
}
