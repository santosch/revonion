export const LINK_STROKE = {
  added: "rv:stroke-accent",
  removed: "rv:stroke-needs",
  unchanged: "rv:stroke-subtle",
} as const;

/** How far a diagram may shrink to fit before it scrolls sideways (labels stay readable). */
export const MIN_SCALE = 0.85;
