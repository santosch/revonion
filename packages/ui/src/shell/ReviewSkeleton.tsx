import { PAGE_INSET } from "../primitives/layout";
import { cx } from "../util";

const bar = (width: string, height = "rv:h-3") => cx("rv:rounded rv:bg-line", height, width);

/** Stands in for a review while it loads: the same layout, so nothing jumps when it arrives. */
export function ReviewSkeleton({ theme = "system" }: { theme?: "light" | "dark" | "system" }) {
  return (
    <div
      data-theme={theme}
      role="status"
      aria-busy="true"
      aria-label="Loading the review"
      className="rv-root rv:flex rv:h-full rv:flex-col rv:motion-safe:animate-pulse"
    >
      <div className="rv:flex rv:h-14 rv:items-center rv:gap-4 rv:border-b rv:border-line rv:px-4">
        <div className={bar("rv:w-64")} />
        <div className={cx(bar("rv:w-80"), "rv:mx-auto")} />
      </div>
      <div className="rv:flex rv:flex-1">
        <div className="rv:hidden rv:w-72 rv:shrink-0 rv:space-y-3 rv:border-r rv:border-line rv:bg-sidebar rv:px-5 rv:py-6 rv:lg:block">
          {["rv:w-40", "rv:w-32", "rv:w-44", "rv:w-36"].map((w) => (
            <div key={w} className={bar(w)} />
          ))}
        </div>
        <div className="rv:flex rv:min-w-0 rv:flex-1 rv:flex-col">
          <div className={cx("rv:flex rv:h-10 rv:items-center rv:border-b rv:border-line", PAGE_INSET)}>
            <div className={bar("rv:w-40")} />
          </div>
          <div
            className={cx("rv:w-full rv:max-w-[calc(48rem+2*var(--rv-page-inset))] rv:space-y-4 rv:pt-10", PAGE_INSET)}
          >
            <div className={bar("rv:w-2/3", "rv:h-7")} />
            <div className={bar("rv:w-full")} />
            <div className={bar("rv:w-5/6")} />
          </div>
        </div>
      </div>
      <div className="rv:h-14 rv:border-t rv:border-line" />
    </div>
  );
}
