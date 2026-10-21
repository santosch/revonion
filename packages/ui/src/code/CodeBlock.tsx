import { FileCode } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A piece of code with its file name: one of the few things that get their own surface, because
 * code is its own object (docs/design.md, "Surfaces").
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
    <figure className="or:overflow-hidden or:rounded-lg or:border or:border-line or:bg-surface">
      <figcaption className="or:flex or:min-h-9 or:items-center or:gap-2 or:border-b or:border-line or:px-3 or:text-xs">
        <FileCode className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />
        <span className="or:min-w-0 or:truncate or:font-mono or:text-fg">{title}</span>
        {meta && <span className="or:shrink-0 or:text-subtle">{meta}</span>}
        {action && <span className="or:ml-auto or:shrink-0">{action}</span>}
      </figcaption>
      {children}
    </figure>
  );
}
