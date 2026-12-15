import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Tooltip } from "./Tooltip";

// A tooltip: a box near what the pointer rests on, in the page's top layer (a popover), so no
// clipping or scrolling container cuts it and it shows over an open dialog too. It opens after a
// moment, at once when moving from one thing with a tooltip to the next, stays while the pointer
// is on it (to read or select in it), and closes on leaving, scrolling or Escape.

const OPEN_MS = 350;
const CLOSE_MS = 150;

/**
 * Tooltips for everything in `root` matching `selector`, with one listener for all of them (a
 * code view has thousands of names). `content` says what an element's tooltip shows, null for
 * none. Returns the tooltip, to render inside `root`'s tree (it takes its colours from there).
 */
export function useTooltips(
  root: RefObject<HTMLElement | null>,
  selector: string,
  content: (element: HTMLElement) => ReactNode
): ReactNode {
  const [shown, setShown] = useState<{ anchor: HTMLElement; node: ReactNode } | null>(null);
  const latest = useRef(content);
  useLayoutEffect(() => {
    latest.current = content;
  });
  const box = useRef<HTMLDivElement>(null);
  const timers = useRef({ open: 0, close: 0 });
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const clear = () => {
      window.clearTimeout(timers.current.open);
      window.clearTimeout(timers.current.close);
    };
    const close = () => {
      clear();
      current.current = null;
      setShown(null);
    };
    const onOver = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
      // Its anchor gone (the page changed under the pointer): no tooltip for nothing.
      if (current.current && !current.current.isConnected) close();
      if (!target || !element.contains(target)) return;
      // Back on the one open: it stays.
      if (target === current.current) {
        window.clearTimeout(timers.current.close);
        return;
      }
      clear();
      const open = () => {
        if (!target.isConnected) return;
        const node = latest.current(target);
        current.current = node === null ? null : target;
        setShown(node === null ? null : { anchor: target, node });
      };
      // From one to the next while one is open: at once, as an editor does.
      if (current.current) open();
      else timers.current.open = window.setTimeout(open, OPEN_MS);
    };
    const onOut = (event: PointerEvent) => {
      const from = event.target instanceof Element ? event.target.closest(selector) : null;
      const to = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (!from || (to && (from.contains(to) || box.current?.contains(to)))) return;
      window.clearTimeout(timers.current.open);
      timers.current.close = window.setTimeout(close, CLOSE_MS);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && current.current) close();
    };
    const onScroll = (event: Event) => {
      if (current.current && !(event.target instanceof Node && box.current?.contains(event.target))) close();
    };
    element.addEventListener("pointerover", onOver);
    element.addEventListener("pointerout", onOut);
    const onDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node && box.current?.contains(event.target))) close();
    };
    element.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      clear();
      element.removeEventListener("pointerover", onOver);
      element.removeEventListener("pointerout", onOut);
      element.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [root, selector]);

  return shown ? (
    <Tooltip
      ref={box}
      anchor={shown.anchor}
      onEnter={() => window.clearTimeout(timers.current.close)}
      onLeave={() => {
        timers.current.close = window.setTimeout(() => {
          current.current = null;
          setShown(null);
        }, CLOSE_MS);
      }}
    >
      {shown.node}
    </Tooltip>
  ) : null;
}
