import type { ReactNode } from "react";
import { cx } from "../util";

/** A list of rows between hairlines (no boxes), e.g. pages to go to. */
export function RowList({ ordered = false, children }: { ordered?: boolean; children: ReactNode }) {
  const List = ordered ? "ol" : "ul";
  return <List className="or:divide-y or:divide-line or:border-y or:border-line">{children}</List>;
}

/** One row of a RowList that leads somewhere: the whole row is the button. */
export function RowButton({
  onClick,
  disabled,
  className,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={cx(
          "or:group or:flex or:w-full or:items-center or:gap-2.5 or:py-2.5 or:text-left or:transition-colors or:enabled:hover:text-accent",
          className
        )}
      >
        {children}
      </button>
    </li>
  );
}
