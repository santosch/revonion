import type { ReviewBundle } from "@revonion/schema";
import { MotionConfig } from "motion/react";
import { useRef, type ReactNode } from "react";
import type { AnswerStore } from "./model/stores";
import type { GitHubReviewSync } from "./model/github-sync";
import type { ViewedSync } from "./model/viewed";
import { ReviewLayout } from "./shell/ReviewLayout";
import { ReviewProvider } from "./state/ReviewProvider";
import { cx } from "./util";

export interface RevonionProps {
  /** A parsed bundle (see `parseBundle` in @revonion/schema). Remount with a new `key` to switch bundles. */
  bundle: ReviewBundle;
  /** Where answers are loaded from and saved to. Defaults to memory only. */
  answerStore?: AnswerStore;
  /**
   * Viewed files on GitHub, if the host can reach them: marking groups marks their files viewed,
   * and files viewed on GitHub count their groups as seen.
   */
  viewedSync?: ViewedSync;
  /**
   * The PR's review on GitHub, if the host can reach it: comments go into the pending review as
   * they're written, the PR's conversations show at their lines, and the review is submitted.
   */
  githubSync?: GitHubReviewSync;
  /** "system" follows the OS. */
  theme?: "light" | "dark" | "system";
  /**
   * Keyboard shortcuts on the whole page ("global", for a standalone app) or only while focus is
   * inside the review ("within", for hosts with shortcuts of their own). With "within", the review
   * itself can hold the focus, so a click anywhere in it keeps its shortcuts working.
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
export function Revonion({
  bundle,
  answerStore,
  viewedSync,
  githubSync,
  theme = "system",
  shortcuts = "global",
  actions,
  className,
}: RevonionProps) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={root}
      data-theme={theme}
      // With shortcuts only while the focus is inside, a click on something that can't take the
      // focus (a heading, empty space) must leave it inside: the browser gives it to the nearest
      // ancestor that can, which is then the review itself, not the host around it.
      {...(shortcuts === "within" ? { tabIndex: -1 } : {})}
      className={cx("or-root or:h-full or:w-full", shortcuts === "within" && "or:outline-none", className)}
    >
      <MotionConfig reducedMotion="user">
        <ReviewProvider
          bundle={bundle}
          answerStore={answerStore}
          viewedSync={viewedSync}
          githubSync={githubSync}
          shortcuts={shortcuts}
          root={root}
        >
          <ReviewLayout actions={actions} />
        </ReviewProvider>
      </MotionConfig>
    </div>
  );
}
