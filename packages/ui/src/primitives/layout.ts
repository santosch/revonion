// Every page is a text column in the middle of the content area, its text left-aligned; only
// code and diagrams run across the full width of the content area. The page (inside the
// scrolling area, so without its scrollbar) is a CSS container, so full-width elements can break
// out of the column from any depth, as long as nothing in between adds horizontal padding. The
// rules are plain CSS in styles.css (`rv-bleed`, `rv-frame`, `rv-spaced`).

/** Horizontal padding of a page's text column. */
export const PAGE_INSET = "rv:px-(--rv-page-inset)";

/**
 * Pulls an element out of the text column to the full width of the content area, less a margin
 * where the area is wide. Inside another full-width element, it stays where it is.
 */
export const FULL_BLEED = "rv-bleed";

/**
 * Full-width code: between two hairlines, or a box where the content area is wide, with room to
 * the text above and below it.
 */
export const CODE_FRAME = "rv-bleed rv-frame rv-spaced";

/** Horizontal padding inside full-width code: where its line numbers and file names start. */
export const CODE_INSET = "rv:px-(--rv-code-inset)";

/** A card's frame (see Card), for cards with a layout of their own: a fold, a reviewer's tile. */
export const CARD = "rv:overflow-hidden rv:rounded-lg rv:border rv:border-line rv:bg-surface";
