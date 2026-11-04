import type { LineComment, Warning } from "@revonion/schema";
import { useEffect, useId, useState } from "react";
import type { Side } from "../model/line-comments";
import { useCodeComments } from "./comments";
import { useCodeWarnings } from "./warnings";

/** The lines being commented on: chosen by dragging (`selecting`), then written about. */
export interface CommentTarget {
  side: Side;
  /** Where the selection started, and where it ends now; either can be the lower line. */
  anchor: number;
  end: number;
  phase: "selecting" | "writing";
  /** What's written so far; kept here so it survives the form moving to another line. */
  body: string;
  /** The comment being edited, if it isn't a new one. */
  editing?: string;
  /** The warning the comment is written from, if it is. */
  warningId?: string;
}

export const targetRange = (target: CommentTarget) => ({
  startLine: Math.min(target.anchor, target.end),
  endLine: Math.max(target.anchor, target.end),
});

/** Mark the elements of a line that a selection can be dragged over, within one view. */
export const LINE_VIEW = "data-comment-view";
export const LINE_SIDE = "data-comment-side";
export const LINE_NUMBER = "data-comment-line";

/**
 * Commenting on the lines of one code view, as on GitHub: press "+" on a line and drag to cover
 * more lines (or Shift-press a second line), write, save. Null when there's no file to comment on
 * or no review to keep the comments.
 */
export function useLineCommenting(path: string | undefined) {
  const store = useCodeComments();
  const codeWarnings = useCodeWarnings();
  const view = useId();
  const [target, setTarget] = useState<CommentTarget | null>(null);
  const selecting = target?.phase === "selecting";
  const side = target?.side;

  // While selecting, the line under the pointer (on the same side, in this view) ends the range.
  useEffect(() => {
    if (!selecting) return;
    const onMove = (event: PointerEvent) => {
      const line = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest(`[${LINE_VIEW}="${CSS.escape(view)}"][${LINE_SIDE}="${side}"]`)
        ?.getAttribute(LINE_NUMBER);
      if (!line) return;
      const end = Number(line);
      setTarget((t) => (t && t.end !== end ? { ...t, end } : t));
    };
    const onUp = () => setTarget((t) => (t ? { ...t, phase: "writing" } : t));
    const onCancel = () => setTarget(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [selecting, side, view]);

  if (!store || !path) return null;
  const comments = store.comments.filter((c) => c.path === path);
  const warnings = codeWarnings?.warnings.filter((w) => w.anchor.path === path) ?? [];
  // Conversations on GitHub on lines of this file (others show with the review's summary).
  const threads = store.threads.filter((t) => t.path === path && t.at && t.at !== "file");

  return {
    view,
    comments,
    warnings,
    threads,
    onGitHub: store.onGitHub,
    github: store.github,
    codeWarnings,
    target,
    /**
     * Starts commenting on a line: with `drag`, a selection that follows the pointer until it's
     * released; with `extend`, the range being written grows to this line.
     */
    start: (lineSide: Side, line: number, { drag, extend }: { drag: boolean; extend: boolean }) =>
      setTarget((t) =>
        extend && t && t.side === lineSide && !t.editing
          ? { ...t, end: line, phase: "writing" }
          : { side: lineSide, anchor: line, end: line, phase: drag ? "selecting" : "writing", body: "" }
      ),
    edit: (comment: LineComment) =>
      setTarget({
        side: comment.side,
        anchor: comment.startLine,
        end: comment.endLine,
        phase: "writing",
        body: comment.body,
        editing: comment.id,
      }),
    /** Starts a comment on a warning's lines, from the comment it suggests. */
    commentOn: (warning: Warning) =>
      setTarget({
        side: warning.anchor.side,
        anchor: warning.anchor.startLine,
        end: warning.anchor.endLine,
        phase: "writing",
        body: warning.comment,
        warningId: warning.id,
      }),
    write: (body: string) => setTarget((t) => (t ? { ...t, body } : t)),
    cancel: () => setTarget(null),
    save: () => {
      if (!target?.body.trim()) return;
      const { body, editing, warningId } = target;
      const id = store.save({ ...(editing && { id: editing }), path, side: target.side, ...targetRange(target), body });
      const warning = warningId ? codeWarnings?.warnings.find((w) => w.id === warningId) : undefined;
      if (warning) codeWarnings?.commented(warning, id);
      setTarget(null);
    },
    remove: (id: string) => store.remove(id),
  };
}

export type LineCommenting = NonNullable<ReturnType<typeof useLineCommenting>>;
