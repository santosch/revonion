import type { ReactNode } from "react";
import { cx } from "../util";
import { CARD } from "./layout";

// The one card of the review: a surface (hairline border, fill, rounded) for what belongs together
// and stands apart from the page: a conversation, the comments that go to the author, the PR's
// description, a fold. Its items are set apart by hairlines; an item can have a tinted header that
// says where it is (a file, the PR as a whole) over its body. A card never sits in another card.

/** A card; a list (`as="ol"` or `"ul"`) has a `CardItem` per entry. */
export function Card({
  as: As = "div",
  label,
  className,
  children,
}: {
  as?: "div" | "ol" | "ul" | "section";
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <As aria-label={label} className={cx(CARD, "rv:divide-y rv:divide-line", className)}>
      {children}
    </As>
  );
}

/** The entries of a card whose frame is its own (a fold): set apart by hairlines, as in `Card`. */
export function CardList({ as: As = "ul", children }: { as?: "ol" | "ul"; children: ReactNode }) {
  return <As className="rv:divide-y rv:divide-line">{children}</As>;
}

/** One entry of a card: a list item in a list card. */
export function CardItem({ as: As = "li", children }: { as?: "li" | "div"; children: ReactNode }) {
  return <As>{children}</As>;
}

/** Where an entry is (a file's name and lines, the PR as a whole), with its links at the right. */
export function CardHeader({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <header className="rv:flex rv:min-w-0 rv:items-center rv:gap-2.5 rv:border-b rv:border-line rv:bg-sunken/60 rv:px-4 rv:py-2.5 rv:text-[13px]">
      {children}
      {end && <span className="rv:ml-auto rv:flex rv:shrink-0 rv:items-center rv:gap-3">{end}</span>}
    </header>
  );
}

/** An entry's content, with the card's padding. */
export function CardBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rv:px-4 rv:py-4", className)}>{children}</div>;
}
