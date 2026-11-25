import type { ReactNode } from "react";

/**
 * Full-width code under a label that names it: the label belongs to the code, so it spans the
 * code's width and starts where the code's file names do, not in the page's text column.
 */
export function CodeSection({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <section className="rv-bleed rv-spaced rv:space-y-2">
      <div className="rv:px-(--rv-code-inset)">{label}</div>
      {children}
    </section>
  );
}
