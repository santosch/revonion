import { useSyncExternalStore } from "react";

// Messages that come and go in a corner of the window: what went wrong and what to do about it,
// or that something finished. One per id: showing an id again replaces its message.

export interface Toast {
  id: string;
  tone: "error" | "done" | "info";
  title: string;
  text?: string;
  /** A button that does what the message suggests. */
  action?: { label: string; run: () => void };
  /** Stays until it's closed (errors do, unless told otherwise). */
  sticky?: boolean;
}

/**
 * An error the reviewer has to act on, outside the review (open the app again, sign in): shown
 * once, whatever failed because of it, until it's closed.
 */
export class ActionNeeded extends Error {
  readonly title: string;

  constructor(title: string, message: string) {
    super(message);
    this.title = title;
  }
}

let toasts: Toast[] = [];
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** How long a message that isn't sticky stays. */
const SHOWN_MS = 6000;

function changed(next: Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

export function dismissToast(id: string) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  if (toasts.some((t) => t.id === id)) changed(toasts.filter((t) => t.id !== id));
}

export function showToast(toast: Omit<Toast, "id"> & { id?: string }): string {
  const id = toast.id ?? `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const shown: Toast = { ...toast, id };
  changed(toasts.some((t) => t.id === id) ? toasts.map((t) => (t.id === id ? shown : t)) : [...toasts, shown]);
  clearTimeout(timers.get(id));
  timers.delete(id);
  if (!(toast.sticky ?? toast.tone === "error"))
    timers.set(
      id,
      setTimeout(() => dismissToast(id), SHOWN_MS)
    );
  return id;
}

/** An error as a message: what failed (`title`), and why. One the reviewer must act on shows once. */
export function toastError(error: unknown, title: string, id?: string) {
  if (error instanceof ActionNeeded) {
    showToast({ id: "action-needed", tone: "error", title: error.title, text: error.message });
    return;
  }
  const text = error instanceof Error ? error.message : String(error);
  showToast({ ...(id ? { id } : {}), tone: "error", title, text });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The messages shown now. */
export const currentToasts = (): Toast[] => toasts;

export function useToasts(): Toast[] {
  return useSyncExternalStore(subscribe, currentToasts, currentToasts);
}
