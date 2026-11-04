import { startTransition, useEffect, useMemo, useState, type RefObject } from "react";
import { settledTokens, type Tokens } from "./highlighter";

/** Asks for a view's tokens; `onScreen` moves them ahead of code that isn't on screen. */
export type HighlightRequest = (onScreen: boolean) => Promise<Tokens>;

/**
 * The tokens of a code view: null until they're ready (the view shows plain code meanwhile), at
 * once when they were made before. They're asked for when the view renders, and hurried along
 * once it's on screen. They arrive in a transition, so a big view takes them in without blocking.
 */
export function useTokens(request: HighlightRequest | null, onScreen: boolean): Tokens {
  const promise = useMemo(() => request?.(false) ?? null, [request]);
  const ready = promise ? settledTokens(promise) : undefined;
  const [arrived, setArrived] = useState<{ promise: Promise<Tokens>; tokens: Tokens } | null>(null);

  useEffect(() => {
    if (request && onScreen) void request(true);
  }, [request, onScreen]);

  useEffect(() => {
    if (!promise || ready !== undefined) return;
    let current = true;
    void promise.then((tokens) => {
      if (current) startTransition(() => setArrived({ promise, tokens }));
    });
    return () => {
      current = false;
    };
  }, [promise, ready]);

  if (!promise) return null;
  return ready ?? (arrived?.promise === promise ? arrived.tokens : null);
}

/** Whether an element is on screen (in its scroll container's view). */
export function useOnScreen(element: RefObject<HTMLElement | null>): boolean {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(Boolean(entry?.isIntersecting)));
    observer.observe(target);
    return () => observer.disconnect();
  }, [element]);
  return onScreen;
}
