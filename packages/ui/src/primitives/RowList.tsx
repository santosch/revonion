import type { ReactNode } from "react";
import { cx } from "../util";

/** A list of rows between hairlines (no boxes), e.g. pages to go to. */
export function RowList({ ordered = false, children }: { ordered?: boolean; children: ReactNode }) {
  const List = ordered ? "ol" : "ul";
  return <List className="rv:divide-y rv:divide-line rv:border-y rv:border-line">{children}</List>;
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
          "rv:group rv:flex rv:w-full rv:items-center rv:gap-2.5 rv:py-2.5 rv:text-left rv:transition-colors rv:enabled:hover:text-accent",
          className
        )}
      >
        {children}
      </button>
    </li>
  );
}
