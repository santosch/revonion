import { useEffect, useEffectEvent, type RefObject } from "react";
import { resolveShortcut, type ShortcutAction } from "../model/shortcuts";

const TEXT_FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Listens for the review's shortcuts: anywhere on the page, or only while focus is inside `root`
 * (for hosts with shortcuts of their own). Keys that a focused control handles itself (Enter or
 * Space on a button or link, anything inside `[data-own-keys]`, anything a React handler already
 * handled) are left to it. `onAction` says whether it used the key; only then is it consumed.
 */
export function useShortcuts(
  root: RefObject<HTMLElement | null>,
  scope: "global" | "within",
  onAction: (action: ShortcutAction) => boolean
) {
  const handle = useEffectEvent(onAction);
  useEffect(() => {
    // On the document, the listener runs after React's own handlers, so it sees what they handled.
    const listener = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (scope === "within" && !(e.target instanceof Node && root.current?.contains(e.target))) return;
      const element = e.target instanceof Element ? e.target : null;
      if ((e.key === "Enter" || e.key === " ") && element?.closest("button, a, [role=button], summary")) return;
      // Forms that handle their own keys (a comment on code) keep them.
      if (element?.closest("[data-own-keys]")) return;
      const action = resolveShortcut({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        inTextField: Boolean(
          element && (TEXT_FIELDS.has(element.tagName) || (element instanceof HTMLElement && element.isContentEditable))
        ),
      });
      if (action && handle(action)) e.preventDefault();
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [root, scope]);
}
