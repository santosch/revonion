import type { LineComment } from "@onion-review/schema";
import { useEffect, useState } from "react";
import type { Side } from "../model/line-comments";
import { useCodeComments } from "./comments";

/** The lines being commented on: chosen by dragging (`selecting`), then written about. */
export interface CommentTarget {
  side: Side;
  /** Where the selection started, and where it ends now; either can be the lower line. */
  anchor: number;
  end: number;
  phase: "selecting" | "writing";
  /** The comment being edited, if it isn't a new one. */
  editing?: string;
}

export const targetRange = (target: CommentTarget) => ({
  startLine: Math.min(target.anchor, target.end),
  endLine: Math.max(target.anchor, target.end),
});

/** Marks the elements of a line that a selection can be dragged over. */
export const LINE_SIDE = "data-comment-side";
export const LINE_NUMBER = "data-comment-line";

/**
 * Commenting on the lines of one code view, as on GitHub: press "+" on a line and drag to cover
 * more lines (or shift-click a second line), write, save. Null when there's no file to comment on
 * or no review to keep the comments.
 */
export function useLineCommenting(path: string | undefined) {
  const store = useCodeComments();
  const [target, setTarget] = useState<CommentTarget | null>(null);
  const selecting = target?.phase === "selecting";
  const side = target?.side;

  // While selecting, the line under the pointer (on the same side) is the end of the range.
  useEffect(() => {
    if (!selecting) return;
    const onMove = (event: PointerEvent) => {
      const line = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest(`[${LINE_SIDE}="${side}"]`)
        ?.getAttribute(LINE_NUMBER);
      if (line) setTarget((t) => (t ? { ...t, end: Number(line) } : t));
    };
    const onUp = () => setTarget((t) => (t ? { ...t, phase: "writing" } : t));
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [selecting, side]);

  if (!store || !path) return null;
  const comments = store.comments.filter((c) => c.path === path);

  return {
    comments,
    target,
    /**
     * Starts commenting on a line: with `drag`, a selection that follows the pointer until it's
     * released; with `extend`, the range being written grows to this line.
     */
    start: (lineSide: Side, line: number, { drag, extend }: { drag: boolean; extend: boolean }) =>
      setTarget((t) =>
        extend && t && t.side === lineSide && !t.editing
          ? { ...t, end: line, phase: "writing" }
          : { side: lineSide, anchor: line, end: line, phase: drag ? "selecting" : "writing" }
      ),
    edit: (comment: LineComment) =>
      setTarget({
        side: comment.side,
        anchor: comment.startLine,
        end: comment.endLine,
        phase: "writing",
        editing: comment.id,
      }),
    cancel: () => setTarget(null),
    save: (body: string) => {
      if (!target) return;
      store.save({
        ...(target.editing && { id: target.editing }),
        path,
        side: target.side,
        ...targetRange(target),
        body,
      });
      setTarget(null);
    },
    remove: (id: string) => store.remove(id),
  };
}

export type LineCommenting = NonNullable<ReturnType<typeof useLineCommenting>>;
