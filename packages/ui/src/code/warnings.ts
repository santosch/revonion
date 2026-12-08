import type { Anchor, Warning } from "@revonion/schema";
import { createContext, use } from "react";
import type { WarningState } from "../model/answers";

/** A group's warnings, for the code views to show next to their lines, with what the reviewer can do. */
export interface CodeWarnings {
  warnings: Warning[];
  state: (warning: Warning) => WarningState;
  dismiss: (warning: Warning) => void;
  reopen: (warning: Warning) => void;
  /** The reviewer saved a comment written from the warning. */
  commented: (warning: Warning, lineCommentId: string) => void;
}

export const CodeWarningsContext = createContext<CodeWarnings | null>(null);

/** The warnings of the code on show, or null where there are none (outside a group's code). */
export const useCodeWarnings = () => use(CodeWarningsContext);

/** The warnings on a file's lines, or on the lines of `anchor` where given. */
export function warningsOn(warnings: Warning[], path: string, anchor?: Anchor): Warning[] {
  return warnings.filter(
    (w) =>
      w.anchor.path === path &&
      (!anchor ||
        (w.anchor.side === anchor.side && w.anchor.startLine <= anchor.endLine && w.anchor.endLine >= anchor.startLine))
  );
}
