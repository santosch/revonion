import type { ReactNode } from "react";
import { cx } from "../util";

/** The small line above a title that says where you are, e.g. "Layer 2 of 3". */
export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="or:text-xs or:font-medium or:tracking-wide or:text-accent or:uppercase">{children}</p>;
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="or:text-[26px] or:leading-tight or:font-semibold or:tracking-tight">{children}</h1>;
}

/** A heading inside a page; spacing above it does the separating, not a box. */
export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cx("or:text-sm or:font-semibold or:text-fg", className)}>{children}</h2>;
}

/** Larger, calmer body text for the first paragraph of a page. */
export function Lead({ children }: { children: ReactNode }) {
  return <div className="or:text-[15px] or:leading-relaxed or:text-muted">{children}</div>;
}
