import type { ComponentProps, ReactNode } from "react";
import { cx } from "../util";
import { Kbd } from "./Kbd";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "rv:bg-accent rv:text-on-accent rv:hover:opacity-90 rv:transition-colors",
  secondary: "rv:border rv:border-line-strong rv:text-fg rv:hover:bg-sunken rv:transition-colors",
  quiet: "rv:text-muted rv:hover:bg-sunken rv:hover:text-fg rv:transition-colors",
  danger: "rv:border rv:border-needs/40 rv:text-needs-text rv:hover:bg-needs-soft rv:transition-colors",
};

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  icon?: ReactNode;
  /** A keyboard shortcut to show next to the label. */
  shortcut?: string;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  shortcut,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        "rv:inline-flex rv:shrink-0 rv:items-center rv:gap-2 rv:rounded-md rv:font-medium rv:whitespace-nowrap rv:transition-colors rv:disabled:opacity-40",
        size === "sm" ? "rv:h-7 rv:px-2.5 rv:text-[13px]" : "rv:h-9 rv:px-3.5 rv:text-sm",
        VARIANTS[variant],
        className
      )}
      {...rest}
    >
      {icon}
      {children}
      {shortcut && <Kbd inverted={variant === "primary"}>{shortcut}</Kbd>}
    </button>
  );
}
