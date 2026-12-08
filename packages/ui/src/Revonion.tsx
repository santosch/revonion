import type { ReviewBundle } from "@revonion/schema";
import { MotionConfig } from "motion/react";
import { useRef, type ReactNode } from "react";
import type { AnswerStore } from "./model/stores";
import type { GitHubReviewSync } from "./model/github-sync";
import type { ViewedSync } from "./model/viewed";
import { ReviewLayout } from "./shell/ReviewLayout";
import { ReviewProvider } from "./state/ReviewProvider";
import type { NewRound } from "./state/context";
import type { StepLocation } from "./model/location";
import type { Home } from "./shell/TopBar";
import type { DiffMode, DiffOptions } from "./model/preferences";
import type { ReviewPane } from "./settings/review-panes";
import { cx } from "./util";
import { Tips } from "./primitives/Tips";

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
  /**
   * Making a new round of the review for the commits that came in since this one, if the host can:
   * the submit page offers it where it says that commits came in.
   */
  newRound?: NewRound;
  /**
   * The diff view (split or unified), when the host keeps it, e.g. in its settings: the review then
   * has no switch of its own, and its shortcut (d) asks the host through `onDiffModeChange`.
   * Without it, the review switches it in its top bar and remembers it in this browser.
   */
  diffMode?: DiffMode;
  onDiffModeChange?: (mode: DiffMode) => void;
  /**
   * What the diff does to make less to read (whitespace, formatting, moves, usage counts), when the
   * host keeps it, e.g. in its settings, with changes through `onDiffOptionsChange`. Without it,
   * the review sets them in its diff menu and remembers them in this browser.
   */
  diffOptions?: DiffOptions;
  onDiffOptionsChange?: (options: DiffOptions) => void;
  /**
   * Opens the host's settings at a section (the account, the diff, the keyboard), when it has a
   * settings window: the review's cog and its ? lead there. Without it, the review opens its own
   * window with those sections.
   */
  onOpenSettings?: (pane: ReviewPane) => void;
  /** "system" follows the OS. */
  theme?: "light" | "dark" | "system";
  /**
   * Keyboard shortcuts on the whole page ("global", for a standalone app) or only while focus is
   * inside the review ("within", for hosts with shortcuts of their own). With "within", the review
   * itself can hold the focus, so a click anywhere in it keeps its shortcuts working.
   */
  shortcuts?: "global" | "within";
  /**
   * Where the host keeps the page shown (for a standalone app: the browser's address and history),
   * so back and forward move between the review's pages. Without it, the review keeps its page alone.
   */
  location?: StepLocation;
  /** Where the logo leads, e.g. the host's list of reviews, and what it says there. */
  home?: Home;
  /** The host's own controls, shown at the end of the top bar (e.g. theme, settings). */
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
  newRound,
  diffMode,
  onDiffModeChange,
  diffOptions,
  onDiffOptionsChange,
  onOpenSettings,
  theme = "system",
  shortcuts = "global",
  location,
  home,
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
      className={cx("rv-root rv:h-full rv:w-full", shortcuts === "within" && "rv:outline-none", className)}
    >
      <MotionConfig reducedMotion="user">
        <ReviewProvider
          bundle={bundle}
          answerStore={answerStore}
          viewedSync={viewedSync}
          githubSync={githubSync}
          newRound={newRound}
          diffMode={diffMode}
          onDiffModeChange={onDiffModeChange}
          diffOptions={diffOptions}
          onDiffOptionsChange={onDiffOptionsChange}
          onOpenSettings={onOpenSettings}
          shortcuts={shortcuts}
          root={root}
          location={location}
        >
          <ReviewLayout actions={actions} home={home} />
        </ReviewProvider>
      </MotionConfig>
      <Tips root={root} />
    </div>
  );
}
