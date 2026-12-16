import { useEffect, useRef, useState, type RefObject } from "react";
import { Avatar } from "./Avatar";
import { cx } from "../util";

// Next to a scrollbar (the page's, a file shown full screen), where in what it scrolls there is
// something to look at: warnings, the conversations on GitHub (with who started them) and the
// reviewer's own comments, at the height they have there. A click scrolls there. What's on show
// marks itself (`data-rv-mark`); the marks follow as files open and fold. A dialog over the page
// has its own marks: the page's leave out what is in it.

type Kind = "warning" | "thread" | "mine";

interface Mark {
  kind: Kind;
  id: string;
  /** Where on the page, from its top (0) to its end (1). */
  at: number;
  label: string;
  who?: { login: string; avatarUrl: string };
  resolved: boolean;
  element: HTMLElement;
}

/** The order marks are drawn in: what matters most on top. */
const LAYER: Record<Kind, number> = { mine: 0, thread: 1, warning: 2 };

function marksIn(page: HTMLElement): Mark[] {
  const height = page.scrollHeight;
  // Nothing to find when the page fits.
  if (height <= page.clientHeight + 1) return [];
  const top = page.getBoundingClientRect().top - page.scrollTop;
  const inDialog = page.closest("dialog");
  // The same warning or comment can be on the page twice (both sides of a split diff): marked once.
  const seen = new Set<string>();
  return [...page.querySelectorAll<HTMLElement>("[data-rv-mark]")].flatMap((element) => {
    const kind = element.dataset.rvMark as Kind;
    if (!(kind in LAYER)) return [];
    if (element.closest("dialog") !== inDialog) return [];
    const box = element.getBoundingClientRect();
    if (box.height === 0) return [];
    const id = `${kind}:${element.dataset.rvId ?? element.dataset.rvLabel}`;
    if (seen.has(id)) return [];
    seen.add(id);
    const login = element.dataset.rvWho;
    return [
      {
        kind,
        id,
        at: Math.min(1, Math.max(0, (box.top - top) / height)),
        label: element.dataset.rvLabel ?? "",
        ...(login ? { who: { login, avatarUrl: element.dataset.rvAvatar ?? "" } } : {}),
        resolved: element.dataset.rvResolved !== undefined,
        element,
      },
    ];
  });
}

const sameMarks = (a: Mark[], b: Mark[]) =>
  a.length === b.length && a.every((m, i) => m.element === b[i]!.element && Math.abs(m.at - b[i]!.at) < 0.001);

export function ScrollMarks({ page }: { page: RefObject<HTMLElement | null> }) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [scrollbar, setScrollbar] = useState(0);
  const frame = useRef(0);

  useEffect(() => {
    const element = page.current;
    if (!element) return;
    const measure = () => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => {
        const found = marksIn(element);
        setMarks((current) => (sameMarks(current, found) ? current : found));
        setScrollbar(element.offsetWidth - element.clientWidth);
      });
    };
    measure();
    // Files open and fold, code blocks render as they come, pages change: the marks follow.
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    const watchContent = () => {
      for (const child of element.children) resized.observe(child);
    };
    watchContent();
    const mutated = new MutationObserver(() => {
      watchContent();
      measure();
    });
    mutated.observe(element, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame.current);
      resized.disconnect();
      mutated.disconnect();
    };
  }, [page]);

  if (marks.length === 0) return null;
  return (
    <div
      className="rv:pointer-events-none rv:absolute rv:inset-y-0 rv:w-4"
      style={{ right: scrollbar }}
      role="navigation"
      aria-label="Warnings and comments on this page"
    >
      {marks
        .toSorted((a, b) => LAYER[a.kind] - LAYER[b.kind])
        .map((mark) => (
          <button
            key={mark.id}
            type="button"
            tabIndex={-1}
            data-rv-tip={mark.label}
            aria-label={mark.label}
            onClick={() => mark.element.scrollIntoView({ block: "center", behavior: "smooth" })}
            className={cx(
              "rv:pointer-events-auto rv:absolute rv:right-0.5 rv:flex rv:-translate-y-1/2 rv:items-center rv:justify-center rv:transition-transform rv:hover:scale-125",
              mark.resolved && "rv:opacity-50"
            )}
            style={{ top: `${mark.at * 100}%` }}
          >
            {mark.kind === "thread" && mark.who ? (
              <span className="rv:rounded-full rv:ring-2 rv:ring-canvas">
                <Avatar who={mark.who} size={14} />
              </span>
            ) : (
              <span
                className={cx(
                  "rv:block rv:h-1 rv:w-3 rv:rounded-full",
                  mark.kind === "warning" ? "rv:bg-routine" : "rv:bg-accent"
                )}
              />
            )}
          </button>
        ))}
    </div>
  );
}
