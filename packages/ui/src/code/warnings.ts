import type { Anchor, Warning } from "@revonion/schema";
import { createContext, use } from "react";
import { warningState, type WarningState } from "../model/answers";
import { useReview } from "../state/context";

/** The warnings of the code on show (a group's), for the code views to show next to their lines. */
export const CodeWarningsContext = createContext<Warning[] | null>(null);

/** The warnings of the code on show, or null where there are none (outside a group's code). */
export const useCodeWarnings = () => use(CodeWarningsContext);

/** What the reviewer did with a warning; renders again only when that changes. */
export function useWarningState(warning: Warning): WarningState {
  return useReview((s) => warningState(s.answers, warning));
}

/** How many of the warnings are still open; renders again only when that number changes. */
export function useOpenWarnings(warnings: Warning[]): number {
  return useReview((s) => warnings.filter((w) => warningState(s.answers, w) === "open").length);
}

/** The warnings on a file's lines, or on the lines of `anchor` where given. */
export function warningsOn(warnings: Warning[], path: string, anchor?: Anchor): Warning[] {
  return warnings.filter(
    (w) =>
      w.anchor.path === path &&
      (!anchor ||
        (w.anchor.side === anchor.side && w.anchor.startLine <= anchor.endLine && w.anchor.endLine >= anchor.startLine))
  );
}
