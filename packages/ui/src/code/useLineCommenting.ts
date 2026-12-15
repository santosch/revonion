import type { LineComment, Warning } from "@revonion/schema";
import { useEffect, useId, useMemo, useState } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import type { LinePlace, Side } from "../model/line-comments";
import { useReviewStore } from "../state/context";

/** The lines being commented on: chosen by dragging (`selecting`), then written about. */
export interface CommentTarget {
  side: Side;
  /** Where the selection started, and where it ends now; either can be the lower line. */
  anchor: number;
  end: number;
  phase: "selecting" | "writing";
  /** The comment being edited, if it isn't a new one. */
  editing?: string;
  /** The warning the comment is written from, if it is. */
  warningId?: string;
}

export const targetRange = (target: CommentTarget) => ({
  startLine: Math.min(target.anchor, target.end),
  endLine: Math.max(target.anchor, target.end),
});

/** Whether one of these places is among the lines being commented on. */
export function isPicked(target: CommentTarget | null, places: LinePlace[]): boolean {
  if (!target) return false;
  const { startLine, endLine } = targetRange(target);
  return places.some(({ side, no }) => side === target.side && no >= startLine && no <= endLine);
}

/** Mark the elements of a line that a selection can be dragged over, within one view. */
export const LINE_VIEW = "data-comment-view";
export const LINE_SIDE = "data-comment-side";
export const LINE_NUMBER = "data-comment-line";

/**
 * What a code view shows besides its code, as a store each line takes its own part of: the lines
 * being commented on, and the declarations whose places are open under their line. Choosing lines
 * renders only the lines whose colour changes, not the whole file.
 */
export interface ViewState {
  target: CommentTarget | null;
  openUsages: ReadonlySet<number>;
  /**
   * What's written so far: kept here so it survives the form moving to another line. No line takes it,
   * so writing renders nothing but the form (which holds the text while it is written).
   */
  draft: string;
}

export type ViewStore = StoreApi<ViewState>;

export function useViewStore(): ViewStore {
  const [store] = useState(() => createStore<ViewState>(() => ({ target: null, openUsages: new Set(), draft: "" })));
  return store;
}

/** Opens or closes the places a declaration (on `line` of the new file) is used. */
export function toggleUsage(view: ViewStore, line: number) {
  view.setState(({ openUsages }) => {
    const next = new Set(openUsages);
    if (!next.delete(line)) next.add(line);
    return { openUsages: next };
  });
}

/**
 * Commenting on the lines of one code view, as on GitHub: press "+" on a line and drag to cover
 * more lines (or Shift-press a second line), write, save. Null when there's no file to comment on
 * or no review to keep the comments. What it returns stays the same while the view lives.
 */
export function useLineCommenting(path: string | undefined, view: ViewStore) {
  const review = useReviewStore();
  const id = useId();
  // The side being selected on, while a selection is dragged; the view renders for nothing else.
  const selecting = useStore(view, (s) => (s.target?.phase === "selecting" ? s.target.side : null));

  // While selecting, the line under the pointer (on the same side, in this view) ends the range.
  useEffect(() => {
    if (!selecting) return;
    const change = (update: (target: CommentTarget) => CommentTarget | null) =>
      view.setState(({ target }) => ({ target: target ? update(target) : null }));
    const onMove = (event: PointerEvent) => {
      const line = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest(`[${LINE_VIEW}="${CSS.escape(id)}"][${LINE_SIDE}="${selecting}"]`)
        ?.getAttribute(LINE_NUMBER);
      if (!line) return;
      const end = Number(line);
      change((t) => (t.end !== end ? { ...t, end } : t));
    };
    const onUp = () => change((t) => ({ ...t, phase: "writing" }));
    const onCancel = () => change(() => null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [selecting, id, view]);

  return useMemo(() => {
    if (!review || !path) return null;
    const target = () => view.getState().target;
    const aim = (next: CommentTarget | null) => view.setState({ target: next });
    return {
      view: id,
      store: view,
      path,
      /**
       * Starts commenting on a line: with `drag`, a selection that follows the pointer until it's
       * released; with `extend`, the range being written grows to this line.
       */
      start: (lineSide: Side, line: number, { drag, extend }: { drag: boolean; extend: boolean }) => {
        const now = target();
        if (extend && now && now.side === lineSide && !now.editing) {
          aim({ ...now, end: line, phase: "writing" });
          return;
        }
        view.setState({ draft: "" });
        aim({ side: lineSide, anchor: line, end: line, phase: drag ? "selecting" : "writing" });
      },
      edit: (comment: LineComment) => {
        view.setState({ draft: comment.body });
        aim({
          side: comment.side,
          anchor: comment.startLine,
          end: comment.endLine,
          phase: "writing",
          editing: comment.id,
        });
      },
      /** Starts a comment on a warning's lines, from the comment it suggests. */
      commentOn: (warning: Warning) => {
        view.setState({ draft: warning.text });
        aim({
          side: warning.anchor.side,
          anchor: warning.anchor.startLine,
          end: warning.anchor.endLine,
          phase: "writing",
          warningId: warning.id,
        });
      },
      /** The text written so far, for a form that opens (again). */
      draft: () => view.getState().draft,
      /** Keeps the text as it is written; nothing renders for it. */
      write: (body: string) => {
        view.setState({ draft: body });
      },
      cancel: () => aim(null),
      save: (body: string) => {
        const now = target();
        if (!now || !body.trim()) return;
        const state = review.getState();
        const saved = state.saveLineComment({
          ...(now.editing && { id: now.editing }),
          path,
          side: now.side,
          ...targetRange(now),
          body,
        });
        if (now.warningId) state.respondToWarning(now.warningId, { state: "commented", lineCommentId: saved });
        view.setState({ draft: "" });
        aim(null);
      },
      remove: (commentId: string) => review.getState().removeLineComment(commentId),
    };
  }, [review, path, view, id]);
}

export type LineCommenting = NonNullable<ReturnType<typeof useLineCommenting>>;
