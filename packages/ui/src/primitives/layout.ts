// Every page is a left-aligned text column; only code and diagrams run across the full width of the content
// area. The page (inside the scrolling area, so without its scrollbar) is a CSS container, so
// full-width elements can break out of the column from any depth, as long as nothing in between
// adds horizontal padding.

/** Horizontal padding of a page's text column. */
export const PAGE_INSET = "or:px-(--or-page-inset)";

/** Pulls an element out of the text column to the full width of the content area. */
export const FULL_BLEED = "or:-ml-(--or-page-inset) or:w-[100cqi]";

/** Horizontal padding inside full-width code: line numbers start where the text starts. */
export const CODE_INSET = "or:px-(--or-code-inset)";
