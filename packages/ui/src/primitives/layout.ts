// Every page is a text column in the middle of the content area, its text left-aligned; only
// code and diagrams run across the full width of the content area. The page (inside the
// scrolling area, so without its scrollbar) is a CSS container, so full-width elements can break
// out of the column from any depth, as long as nothing in between adds horizontal padding.

/** Horizontal padding of a page's text column. */
export const PAGE_INSET = "rv:px-(--rv-page-inset)";

/**
 * Pulls an element out of the text column to the full width of the content area: back by the
 * column's padding and by the room on its left, where the area is wider than the column.
 */
export const FULL_BLEED =
  "rv:ml-[calc(-1_*_(max(0px,_(100cqi_-_var(--rv-page-width))_/_2)_+_var(--rv-page-inset)))] rv:w-[100cqi]";

/** Horizontal padding inside full-width code: line numbers start at the content area's edge, past the page's padding. */
export const CODE_INSET = "rv:px-(--rv-code-inset)";
