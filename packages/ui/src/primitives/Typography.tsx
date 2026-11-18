import type { ReactNode } from "react";
import { cx } from "../util";

/**
 * The top of every page: the title, with its labels (triage, kind) on the same line at the right,
 * and what follows it (a lead, a summary) below.
 */
export function PageHeader({ title, tags, children }: { title: ReactNode; tags?: ReactNode; children?: ReactNode }) {
  return (
    <header className="rv:space-y-3">
      <div className="rv:flex rv:items-start rv:justify-between rv:gap-4">
        <h1 className="rv:min-w-0 rv:flex-1 rv:text-[26px] rv:leading-tight rv:font-semibold rv:tracking-tight rv:[overflow-wrap:anywhere]">
          {title}
        </h1>
        {tags && <div className="rv:mt-1.5 rv:flex rv:shrink-0 rv:items-center rv:gap-2">{tags}</div>}
      </div>
      {children}
    </header>
  );
}

/** A heading inside a page; spacing above it does the separating, not a box. */
export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cx("rv:text-sm rv:font-semibold rv:text-fg", className)}>{children}</h2>;
}

/** Larger, calmer body text for the first paragraph of a page. */
export function Lead({ children }: { children: ReactNode }) {
  return <div className="rv:text-[15px] rv:leading-relaxed rv:text-muted">{children}</div>;
}
