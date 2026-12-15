import { useEffect, type RefObject } from "react";
import { useTooltips } from "./useTooltips";

/**
 * The short tooltips of everything in `root` with a `data-rv-tip` (the text it shows): one shared
 * box instead of the browser's own. Each `.rv-root` has one, for its own elements only. Screen
 * readers get the text too, as the element's description (unless it is its name already).
 */
export function Tips({ root }: { root: RefObject<HTMLElement | null> }) {
  useEffect(() => {
    const element = root.current;
    if (!element || typeof MutationObserver === "undefined") return;
    const describe = (scope: Element) => {
      const tipped = scope.matches("[data-rv-tip]") ? [scope] : [];
      for (const each of [...tipped, ...scope.querySelectorAll("[data-rv-tip]")]) {
        const text = each.getAttribute("data-rv-tip");
        if (text && each.getAttribute("aria-label") !== text) each.setAttribute("aria-description", text);
        else each.removeAttribute("aria-description");
      }
    };
    describe(element);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes" && record.target instanceof Element) {
          const text = record.target.getAttribute("data-rv-tip");
          if (text === null) record.target.removeAttribute("aria-description");
          else describe(record.target);
        }
        for (const added of record.addedNodes) if (added instanceof Element) describe(added);
      }
    });
    observer.observe(element, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-rv-tip"] });
    return () => observer.disconnect();
  }, [root]);

  return useTooltips(root, "[data-rv-tip]", (element) => {
    const text = element.dataset.rvTip;
    if (!text || element.closest(".rv-root") !== root.current) return null;
    return <p className="rv:max-w-80 rv:px-2.5 rv:py-1.5 rv:text-[12px] rv:leading-snug">{text}</p>;
  });
}
