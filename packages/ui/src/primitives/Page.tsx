import type { ReactNode } from "react";
import { cx } from "../util";
import { PAGE_INSET } from "./layout";

/**
 * A page: one column at a readable width, in the middle, its text left-aligned. Code and diagrams inside break out to the
 * full width of the content area (see FULL_BLEED).
 */
export function Page({ children }: { children: ReactNode }) {
  return (
    <div
      className={cx(
        "rv-page rv:mx-auto rv:w-full rv:max-w-(--rv-page-width) rv:space-y-10 rv:pt-10 rv:pb-16",
        PAGE_INSET
      )}
    >
      {children}
    </div>
  );
}
