import type { ReactNode } from "react";
import { cx } from "../util";

/** A key, as shown in shortcut hints. */
export function Kbd({ children, inverted = false }: { children: ReactNode; inverted?: boolean }) {
  return (
    <kbd
      className={cx(
        "or:inline-flex or:h-[18px] or:min-w-[18px] or:items-center or:justify-center or:rounded or:border or:px-1 or:font-mono or:text-[11px] or:leading-none",
        inverted ? "or:border-on-accent/40 or:text-on-accent/90" : "or:border-line-strong or:text-muted"
      )}
    >
      {children}
    </kbd>
  );
}
