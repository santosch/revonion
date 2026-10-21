import type { ReactNode } from "react";
import { cx } from "../util";
import { PAGE_INSET } from "./layout";

/**
 * A page's content column. "text" keeps lines readable for prose and decisions; "wide" gives
 * side-by-side code the room it needs.
 */
export function Page({ width = "text", children }: { width?: "text" | "wide"; children: ReactNode }) {
  return (
    <div
      className={cx(
        "or:mx-auto or:w-full or:space-y-10 or:pt-10 or:pb-16",
        PAGE_INSET,
        width === "text" ? "or:max-w-3xl" : "or:max-w-[1440px]"
      )}
    >
      {children}
    </div>
  );
}
