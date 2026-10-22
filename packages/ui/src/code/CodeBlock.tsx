import { FileCode } from "lucide-react";
import type { ReactNode } from "react";
import { CODE_INSET, FULL_BLEED } from "../primitives/layout";
import { cx } from "../util";

/**
 * A piece of code with its file name: a tall tinted header directly on the code, so a new file
 * stands out from the lines before it. A standalone block runs across the full width of the content
 * area between two hairlines; inside a list of files (`framed={false}`), the list draws one hairline between files.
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
  // The file name stands out from its folder.
  const slash = title.lastIndexOf("/") + 1;
  const folder = title.slice(0, slash);
  const name = title.slice(slash);
  return (
    <figure className={cx(framed && FULL_BLEED, framed && "or:border-y or:border-line")}>
      <figcaption
        className={cx(
          "or:sticky or:top-0 or:z-20 or:flex or:h-11 or:items-center or:gap-2.5 or:bg-sunken or:text-[13px]",
          CODE_INSET
        )}
      >
        <FileCode className="or:size-4 or:shrink-0 or:text-muted" aria-hidden />
        <span className="or:min-w-0 or:truncate or:font-mono">
          <span className="or:text-muted">{folder}</span>
          <span className="or:font-medium or:text-fg">{name}</span>
        </span>
        {meta && <span className="or:shrink-0 or:text-xs or:text-subtle">{meta}</span>}
        {action && <span className="or:ml-auto or:flex or:shrink-0 or:items-center or:gap-4 or:text-xs">{action}</span>}
      </figcaption>
      <div className="or:bg-surface">{children}</div>
    </figure>
  );
}
