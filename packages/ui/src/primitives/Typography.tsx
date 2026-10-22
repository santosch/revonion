import type { ReactNode } from "react";
import { cx } from "../util";

/**
 * The top of every page: the title, with its labels (triage, kind) on the same line at the right,
 * and what follows it (a lead, a summary) below.
 */
export function PageHeader({ title, tags, children }: { title: ReactNode; tags?: ReactNode; children?: ReactNode }) {
  return (
    <header className="or:space-y-3">
      <div className="or:flex or:items-start or:justify-between or:gap-4">
        <h1 className="or:min-w-0 or:flex-1 or:text-[26px] or:leading-tight or:font-semibold or:tracking-tight or:[overflow-wrap:anywhere]">
          {title}
        </h1>
        {tags && <div className="or:mt-1.5 or:flex or:shrink-0 or:items-center or:gap-2">{tags}</div>}
      </div>
      {children}
    </header>
  );
}

/** A heading inside a page; spacing above it does the separating, not a box. */
export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cx("or:text-sm or:font-semibold or:text-fg", className)}>{children}</h2>;
}

/** Larger, calmer body text for the first paragraph of a page. */
export function Lead({ children }: { children: ReactNode }) {
  return <div className="or:text-[15px] or:leading-relaxed or:text-muted">{children}</div>;
}
