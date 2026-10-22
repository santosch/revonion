import { PAGE_INSET } from "../primitives/layout";
import { cx } from "../util";

const bar = (width: string, height = "or:h-3") => cx("or:rounded or:bg-line", height, width);

/** Stands in for a review while it loads: the same layout, so nothing jumps when it arrives. */
export function ReviewSkeleton({ theme = "system" }: { theme?: "light" | "dark" | "system" }) {
  return (
    <div
      data-theme={theme}
      role="status"
      aria-busy="true"
      aria-label="Loading the review"
      className="or-root or:flex or:h-full or:flex-col or:motion-safe:animate-pulse"
    >
      <div className="or:flex or:h-14 or:items-center or:gap-4 or:border-b or:border-line or:px-4">
        <div className={bar("or:w-64")} />
        <div className={cx(bar("or:w-80"), "or:mx-auto")} />
      </div>
      <div className="or:flex or:flex-1">
        <div className="or:hidden or:w-72 or:shrink-0 or:space-y-3 or:border-r or:border-line or:bg-sidebar or:px-5 or:py-6 or:lg:block">
          {["or:w-40", "or:w-32", "or:w-44", "or:w-36"].map((w) => (
            <div key={w} className={bar(w)} />
          ))}
        </div>
        <div className="or:flex or:min-w-0 or:flex-1 or:flex-col">
          <div className={cx("or:flex or:h-10 or:items-center or:border-b or:border-line", PAGE_INSET)}>
            <div className={bar("or:w-40")} />
          </div>
          <div
            className={cx("or:w-full or:max-w-[calc(48rem+2*var(--or-page-inset))] or:space-y-4 or:pt-10", PAGE_INSET)}
          >
            <div className={bar("or:w-2/3", "or:h-7")} />
            <div className={bar("or:w-full")} />
            <div className={bar("or:w-5/6")} />
          </div>
        </div>
      </div>
      <div className="or:h-14 or:border-t or:border-line" />
    </div>
  );
}
