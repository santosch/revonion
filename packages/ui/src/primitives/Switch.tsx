import type { ReactNode } from "react";
import { cx } from "../util";

/** A setting that is on or off: its label and what it does on the left, the switch on the right. */
export function Switch({
  checked,
  onChange,
  label,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** What it does, under the label. */
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="rv:group rv:flex rv:w-full rv:items-start rv:gap-4 rv:text-left"
    >
      <span className="rv:min-w-0 rv:flex-1 rv:space-y-0.5">
        <span className="rv:block rv:text-[13px] rv:font-medium rv:text-fg">{label}</span>
        {children && <span className="rv:block rv:text-xs rv:leading-relaxed rv:text-muted">{children}</span>}
      </span>
      <span
        aria-hidden
        className={cx(
          "rv:relative rv:mt-0.5 rv:inline-flex rv:h-5 rv:w-9 rv:shrink-0 rv:rounded-full rv:transition-colors",
          "rv:group-focus-visible:outline-2 rv:group-focus-visible:outline-offset-2 rv:group-focus-visible:outline-accent",
          checked ? "rv:bg-accent" : "rv:bg-line-strong"
        )}
      >
        <span
          className={cx(
            "rv:absolute rv:top-0.5 rv:left-0.5 rv:size-4 rv:rounded-full rv:bg-surface rv:shadow-sm rv:transition-transform",
            checked && "rv:translate-x-4"
          )}
        />
      </span>
    </button>
  );
}
