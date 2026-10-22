import type { Transition, Variants } from "motion/react";

// Motion in the UI is short and calm: things slide a little in the direction you're going and
// fade, nothing bounces. A page leaving and the next arriving move at the same time, so there's
// never an empty moment between them. Users who ask for reduced motion get none (see MotionConfig in OnionReview).

export const EASE: Transition = { duration: 0.2, ease: [0.25, 0.1, 0.25, 1] };

/** A page entering from the side you're moving towards while the last one leaves; `custom` is the direction. */
export const slide: Variants = {
  enter: (direction: 1 | -1) => ({ opacity: 0, x: direction * 32 }),
  center: { opacity: 1, x: 0, transition: { ...EASE, duration: 0.24 } },
  exit: (direction: 1 | -1) => ({ opacity: 0, x: direction * -32, transition: { ...EASE, duration: 0.24 } }),
};

/** The selection highlight and tab underline glide to their new place. */
export const GLIDE: Transition = { type: "spring", stiffness: 500, damping: 40, mass: 0.8 };
