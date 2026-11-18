import type { ReactNode } from "react";
import { cx } from "../util";

/** A key, as shown in shortcut hints. */
export function Kbd({ children, inverted = false }: { children: ReactNode; inverted?: boolean }) {
  return (
    <kbd
      className={cx(
        "rv:inline-flex rv:h-[18px] rv:min-w-[18px] rv:items-center rv:justify-center rv:rounded rv:border rv:px-1 rv:font-mono rv:text-[11px] rv:leading-none",
        inverted ? "rv:border-on-accent/40 rv:text-on-accent/90" : "rv:border-line-strong rv:text-muted"
      )}
    >
      {children}
    </kbd>
  );
}
