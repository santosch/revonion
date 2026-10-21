import { FileCode } from "lucide-react";
import type { ReactNode } from "react";
import { CODE_INSET, FULL_BLEED } from "../primitives/layout";
import { cx } from "../util";

/**
 * A piece of code with its file name: a tinted header directly on top of the code band, no lines
 * between them. A standalone block runs across the full width of the content area between two
 * hairlines; inside a list of files (`framed={false}`), the list draws one hairline between files.
 * The header stays in view while the code scrolls past it.
 */
export function CodeBlock({
  title,
  meta,
  action,
  framed = true,
  children,
}: {
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  framed?: boolean;
  children: ReactNode;
}) {
  return (
    <figure className={cx(framed && FULL_BLEED, framed && "or:border-y or:border-line")}>
      <figcaption
        className={cx(
          "or:sticky or:top-0 or:z-10 or:flex or:h-9 or:items-center or:gap-2 or:bg-sunken or:text-xs",
          CODE_INSET
        )}
      >
        <FileCode className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />
        <span className="or:min-w-0 or:truncate or:font-mono or:text-fg">{title}</span>
        {meta && <span className="or:shrink-0 or:text-subtle">{meta}</span>}
        {action && <span className="or:ml-auto or:flex or:shrink-0 or:items-center or:gap-3">{action}</span>}
      </figcaption>
      <div className="or:bg-surface">{children}</div>
    </figure>
  );
}
