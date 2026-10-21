import { FileCode } from "lucide-react";
import type { ReactNode } from "react";
import { PAGE_BLEED, PAGE_INSET } from "../primitives/layout";
import { cx } from "../util";

/**
 * A piece of code with its file name. Not a card: it runs to the edges of the page's content
 * column, a slim header between hairlines names the file, and the code sits on a lighter band.
 * Consecutive blocks stack, separated by their headers. Code lines start where the page's text
 * starts.
 */
export function CodeBlock({
  title,
  meta,
  action,
  children,
}: {
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className={PAGE_BLEED}>
      <figcaption
        className={cx("or:flex or:h-8 or:items-center or:gap-2 or:border-y or:border-line or:text-xs", PAGE_INSET)}
      >
        <FileCode className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />
        <span className="or:min-w-0 or:truncate or:font-mono or:text-fg">{title}</span>
        {meta && <span className="or:shrink-0 or:text-subtle">{meta}</span>}
        {action && <span className="or:ml-auto or:shrink-0">{action}</span>}
      </figcaption>
      <div className="or:border-b or:border-line or:bg-surface">{children}</div>
    </figure>
  );
}
