// The page's side padding (the CSS variable --or-page-inset, set in styles.css), and its
// counterpart for content that runs to the page's edges, like code.

/** Horizontal padding of a page's content column. */
export const PAGE_INSET = "or:px-(--or-page-inset)";

/** Pulls an element out to the edges of the page's content column. */
export const PAGE_BLEED = "or:-mx-(--or-page-inset)";
