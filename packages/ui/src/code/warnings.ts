import type { Warning } from "@onion-review/schema";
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
