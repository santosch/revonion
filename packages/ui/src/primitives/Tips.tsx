import type { RefObject } from "react";
import { useTooltips } from "./useTooltips";

/**
 * The short tooltips of everything in `root` with a `data-rv-tip` (the text it shows): one shared
 * box instead of the browser's own. Each `.rv-root` has one, for its own elements only.
 */
export function Tips({ root }: { root: RefObject<HTMLElement | null> }) {
  return useTooltips(root, "[data-rv-tip]", (element) => {
    const text = element.dataset.rvTip;
    if (!text || element.closest(".rv-root") !== root.current) return null;
    return <p className="rv:max-w-80 rv:px-2.5 rv:py-1.5 rv:text-[12px] rv:leading-snug">{text}</p>;
  });
}
