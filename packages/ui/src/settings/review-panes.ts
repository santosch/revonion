import { FileDiff, Keyboard, UserRound } from "lucide-react";

/** The sections a review's settings have, as each place that opens them names them. */
export const REVIEW_PANES = {
  profile: {
    label: "Profile",
    icon: UserRound,
    text: "The GitHub account Revonion reads PRs and writes your reviews as.",
  },
  diff: {
    label: "Diff view",
    icon: FileDiff,
    text: "How the changes of a PR show in a review: the code pages, the decisions' code, the files of a group.",
  },
  keyboard: {
    label: "Keyboard",
    icon: Keyboard,
    text: "In a review, the keyboard does it all. Press ? there to see these at any time.",
  },
} as const;

export type ReviewPane = keyof typeof REVIEW_PANES;
