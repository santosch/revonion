import { ChevronDown, FileCode } from "lucide-react";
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
  onFold,
  children,
}: {
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  framed?: boolean;
  /** Folds the code away: a list opened it, and a click on its name closes it again. */
  onFold?: () => void;
  children: ReactNode;
}) {
  // The file name stands out from its folder.
  const slash = title.lastIndexOf("/") + 1;
  const folder = title.slice(0, slash);
  const name = title.slice(slash);
  const heading = (
    <>
      <FileCode className="rv:size-4 rv:shrink-0 rv:text-muted" aria-hidden />
      <span className="rv:min-w-0 rv:truncate rv:font-mono">
        <span className="rv:text-muted">{folder}</span>
        <span className="rv:font-medium rv:text-fg">{name}</span>
      </span>
      {meta && <span className="rv:shrink-0 rv:text-xs rv:text-subtle">{meta}</span>}
    </>
  );
  return (
    <figure className={cx(framed && FULL_BLEED, framed && "rv:border-y rv:border-line")}>
      <figcaption
        className={cx(
          "rv:sticky rv:top-0 rv:z-20 rv:flex rv:h-11 rv:items-center rv:gap-2.5 rv:bg-sunken rv:text-[13px]",
          CODE_INSET
        )}
      >
        {onFold ? (
          <button
            type="button"
            onClick={onFold}
            aria-expanded
            className="rv:flex rv:min-w-0 rv:flex-1 rv:items-center rv:gap-2.5 rv:self-stretch rv:text-left rv:transition-colors rv:hover:text-accent"
          >
            <ChevronDown className="rv:size-3.5 rv:shrink-0 rv:text-subtle" aria-hidden />
            {heading}
          </button>
        ) : (
          heading
        )}
        {action && <span className="rv:ml-auto rv:flex rv:shrink-0 rv:items-center rv:gap-4 rv:text-xs">{action}</span>}
      </figcaption>
      <div className="rv:bg-surface">{children}</div>
    </figure>
  );
}
