import { useEffect, type RefObject } from "react";
import { showToast } from "../model/toasts";
import { useReview } from "./context";

/** How long the page has to show what's revealed (it slides in, files open, code renders). */
const WAIT_MS = 3000;
/** How long what's revealed stays marked. */
const FLASH_MS = 1800;

/**
 * Once the page with what's being revealed shows: scrolls it into the middle and marks it a
 * moment. When the page doesn't show it, says so, with the way to it on GitHub.
 */
export function useReveal(page: RefObject<HTMLElement | null>) {
  const { revealing, revealed, position } = useReview();
  useEffect(() => {
    if (!revealing) return;
    const started = performance.now();
    let frame = 0;
    const selector = `[data-rv-id="${CSS.escape(revealing.id)}"]`;
    const look = () => {
      const found = page.current?.querySelector<HTMLElement>(selector);
      if (found) {
        found.scrollIntoView({ block: "center", behavior: "smooth" });
        flash(selector);
        revealed();
        return;
      }
      if (performance.now() - started < WAIT_MS) {
        frame = requestAnimationFrame(look);
        return;
      }
      revealed();
      showToast({
        tone: "info",
        title: "It isn't shown in the review",
        text: "It's on code the review doesn't show (it changed since, or isn't part of the PR's diff).",
        ...(revealing.url
          ? { action: { label: "Open it on GitHub", run: () => window.open(revealing.url, "_blank") } }
          : {}),
      });
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
    // Looks again once the page it's on shows.
  }, [revealing, position.index]);
}

/**
 * Marks what the selector finds a moment, by a style rule rather than on the element: the page
 * may render it again meanwhile (it settles after sliding in), and the mark stays on.
 */
function flash(selector: string) {
  const style = document.createElement("style");
  style.textContent = `.rv-root ${selector} { border-radius: 6px; animation: rv-flash ${FLASH_MS}ms ease-out; }`;
  document.head.append(style);
  setTimeout(() => style.remove(), FLASH_MS);
}
