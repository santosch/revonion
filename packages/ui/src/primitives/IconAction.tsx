import type { ReactNode } from "react";
import { cx } from "../util";

// An action on something shown (edit it, delete it, open it on GitHub) as a small icon, what it
// does in its tooltip. Edits show where the pointer is: on the item (`rv:group/item`), or with the
// keyboard's focus; on touch screens always.

const BASE =
  "rv:inline-flex rv:shrink-0 rv:items-center rv:justify-center rv:rounded-md rv:p-1 rv:text-muted rv:transition-[color,background-color,opacity] rv:duration-150";

const REVEAL =
  "rv:opacity-0 rv:group-hover/item:opacity-100 rv:group-focus-within/item:opacity-100 rv:focus-visible:opacity-100 rv:pointer-coarse:opacity-100";

export function IconAction({
  label,
  children,
  onClick,
  href,
  reveal = false,
  danger = false,
}: {
  /** What it does: its tooltip, and its name for screen readers. */
  label: string;
  /** The icon. */
  children: ReactNode;
  onClick?: () => void;
  /** A page elsewhere (GitHub's), opened in a new tab. */
  href?: string;
  /** Shown only on the item under the pointer (`rv:group/item`), as edits are. */
  reveal?: boolean;
  danger?: boolean;
}) {
  const className = cx(
    BASE,
    danger ? "rv:hover:bg-needs-soft rv:hover:text-needs-text" : "rv:hover:bg-sunken rv:hover:text-fg",
    reveal && REVEAL
  );
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" aria-label={label} data-rv-tip={label} className={className}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-label={label} data-rv-tip={label} className={className}>
      {children}
    </button>
  );
}
