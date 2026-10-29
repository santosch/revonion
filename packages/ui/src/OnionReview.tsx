import type { ReviewBundle } from "@onion-review/schema";
import { MotionConfig } from "motion/react";
import { useRef, type ReactNode } from "react";
import type { AnswerStore } from "./model/stores";
import type { ViewedSync } from "./model/viewed";
import { ReviewLayout } from "./shell/ReviewLayout";
import { ReviewProvider } from "./state/ReviewProvider";
import { cx } from "./util";

export interface OnionReviewProps {
  /** A parsed bundle (see `parseBundle` in @onion-review/schema). Remount with a new `key` to switch bundles. */
  bundle: ReviewBundle;
  /** Where answers are loaded from and saved to. Defaults to memory only. */
  answerStore?: AnswerStore;
  /**
   * Viewed files on GitHub, if the host can reach them: marking groups marks their files viewed,
   * and files viewed on GitHub count their groups as seen.
   */
  viewedSync?: ViewedSync;
  /** "system" follows the OS. */
  theme?: "light" | "dark" | "system";
  /**
   * Keyboard shortcuts on the whole page ("global", for a standalone app) or only while focus is
   * inside the review ("within", for hosts with shortcuts of their own).
   */
  shortcuts?: "global" | "within";
  /** The host's own controls, shown at the end of the top bar (e.g. theme, open another review). */
  actions?: ReactNode;
  className?: string;
}

/**
 * The review of one bundle, layer by layer, one decision at a time. Fills its container; give it
 * a height.
 */
export function OnionReview({
  bundle,
  answerStore,
  viewedSync,
  theme = "system",
  shortcuts = "global",
  actions,
  className,
}: OnionReviewProps) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root} data-theme={theme} className={cx("or-root or:h-full or:w-full", className)}>
      <MotionConfig reducedMotion="user">
        <ReviewProvider
          bundle={bundle}
          answerStore={answerStore}
          viewedSync={viewedSync}
          shortcuts={shortcuts}
          root={root}
        >
          <ReviewLayout actions={actions} />
        </ReviewProvider>
      </MotionConfig>
    </div>
  );
}
