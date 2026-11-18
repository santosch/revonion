import type { ReactNode } from "react";
import { cx } from "../util";
import { PAGE_INSET } from "./layout";

/**
 * A page: one left-aligned column at a readable width. Code and diagrams inside break out to the
 * full width of the content area (see FULL_BLEED).
 */
export function Page({ children }: { children: ReactNode }) {
  return (
    <div
      className={cx(
        "rv:w-full rv:max-w-[calc(48rem+2*var(--rv-page-inset))] rv:space-y-10 rv:pt-10 rv:pb-16",
        PAGE_INSET
      )}
    >
      {children}
    </div>
  );
}
