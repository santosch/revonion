import { useEffect, useEffectEvent, type RefObject } from "react";
import { resolveShortcut, type ShortcutAction } from "../model/shortcuts";

const TEXT_FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Listens for the review's shortcuts: on the whole window, or only while focus is inside `root`
 * (for hosts with shortcuts of their own). Keys that a focused control handles itself (Enter or
 * Space on a button or link, anything inside `[data-own-keys]`) are left to it.
 */
export function useShortcuts(
  root: RefObject<HTMLElement | null>,
  scope: "global" | "within",
  onAction: (action: ShortcutAction) => void
) {
  const handle = useEffectEvent(onAction);
  useEffect(() => {
    const target: HTMLElement | Window | null = scope === "global" ? window : root.current;
    if (!target) return;
    const listener = (event: Event) => {
      const e = event as KeyboardEvent;
      if (e.defaultPrevented || e.isComposing) return;
      const element = e.target instanceof HTMLElement ? e.target : null;
      if ((e.key === "Enter" || e.key === " ") && element?.closest("button, a, [role=button], summary")) return;
      // Forms that handle their own keys (a comment on code) keep them.
      if (element?.closest("[data-own-keys]")) return;
      const action = resolveShortcut({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        inTextField: Boolean(element && (TEXT_FIELDS.has(element.tagName) || element.isContentEditable)),
      });
      if (!action) return;
      e.preventDefault();
      handle(action);
    };
    target.addEventListener("keydown", listener);
    return () => target.removeEventListener("keydown", listener);
  }, [root, scope]);
}
