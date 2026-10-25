export const LINK_STROKE = {
  added: "or:stroke-accent",
  removed: "or:stroke-needs",
  unchanged: "or:stroke-subtle",
} as const;

/** How far a diagram may shrink to fit before it scrolls sideways (labels stay readable). */
export const MIN_SCALE = 0.85;
