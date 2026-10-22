import type { ComponentProps, ReactNode } from "react";
import { cx } from "../util";
import { Kbd } from "./Kbd";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "or:bg-accent or:text-on-accent or:hover:opacity-90 or:transition-colors",
  secondary: "or:border or:border-line-strong or:text-fg or:hover:bg-sunken or:transition-colors",
  quiet: "or:text-muted or:hover:bg-sunken or:hover:text-fg or:transition-colors",
  danger: "or:border or:border-needs/40 or:text-needs-text or:hover:bg-needs-soft or:transition-colors",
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
        "or:inline-flex or:shrink-0 or:items-center or:gap-2 or:rounded-md or:font-medium or:whitespace-nowrap or:transition-colors or:disabled:opacity-40",
        size === "sm" ? "or:h-7 or:px-2.5 or:text-[13px]" : "or:h-9 or:px-3.5 or:text-sm",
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
