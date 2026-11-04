import { useEffect, useEffectEvent } from "react";

/** How often GitHub is asked again while the review is visible. */
const EVERY_MS = 60_000;

/**
 * Calls `refresh` when `enabled` turns on, when the review is looked at again, and every minute
 * while it's visible: what changed on GitHub meanwhile shows without a reload.
 */
export function useWhileVisible(refresh: () => void, enabled: boolean) {
  const onRefresh = useEffectEvent(refresh);
  useEffect(() => {
    if (!enabled) return;
    onRefresh();
    const onReturn = () => {
      if (document.visibilityState === "visible") onRefresh();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    const timer = setInterval(onReturn, EVERY_MS);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      clearInterval(timer);
    };
  }, [enabled]);
}
