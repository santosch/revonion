import { createContext } from "react";
import type { Definition } from "./code-facts";

/** Going to where a name is declared (Ctrl/Cmd-click): the review's own window over the page. */
export interface CodeNav {
  openDefinition: (definition: Definition) => void;
}

export const CodeNavContext = createContext<CodeNav | null>(null);

/** Whether this is a Mac, where Cmd does what Ctrl does elsewhere. */
export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
