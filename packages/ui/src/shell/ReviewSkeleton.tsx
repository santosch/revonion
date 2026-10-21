import { cx } from "../util";

const bar = (width: string, height = "or:h-3") => cx("or:rounded or:bg-line", height, width);

/** Stands in for a review while it loads: the same layout, so nothing jumps when it arrives. */
export function ReviewSkeleton({ theme = "system" }: { theme?: "light" | "dark" | "system" }) {
  return (
    <div
      data-theme={theme}
      aria-busy="true"
      aria-label="Loading the review"
      className="or-root or:flex or:h-full or:flex-col or:animate-pulse"
    >
      <div className="or:flex or:h-12 or:items-center or:gap-4 or:border-b or:border-line or:px-4">
        <div className={bar("or:w-64")} />
        <div className={cx(bar("or:w-80"), "or:mx-auto")} />
      </div>
      <div className="or:flex or:flex-1">
        <div className="or:hidden or:w-64 or:space-y-3 or:border-r or:border-line or:px-5 or:py-6 or:lg:block">
          {["or:w-40", "or:w-32", "or:w-44", "or:w-36"].map((w) => (
            <div key={w} className={bar(w)} />
          ))}
        </div>
        <div className="or:mx-auto or:w-full or:max-w-3xl or:space-y-4 or:px-10 or:pt-10">
          <div className={bar("or:w-24")} />
          <div className={bar("or:w-2/3", "or:h-7")} />
          <div className={bar("or:w-full")} />
          <div className={bar("or:w-5/6")} />
        </div>
      </div>
      <div className="or:h-14 or:border-t or:border-line" />
    </div>
  );
}
