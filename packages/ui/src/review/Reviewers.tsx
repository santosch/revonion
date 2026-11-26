import type { GitHubReview, ReviewVerdict } from "@revonion/schema";
import {
  Check,
  ChevronDown,
  CircleSlash,
  Clock,
  FileDiff,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { reviewerTiles, type ReviewerTile } from "../model/history";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { Markdown } from "../primitives/Markdown";
import { EASE } from "../primitives/motion";
import { SectionTitle } from "../primitives/Typography";
import { useReview } from "../state/context";
import { ago, when } from "../time";
import { cx, plural } from "../util";

// Where everyone asked to review the PR stands, the signed-in user first: their verdict, when, on
// which commit, and what they wrote with it.

const VERDICT: Record<ReviewVerdict, { label: string; icon: LucideIcon; tone: string }> = {
  APPROVED: { label: "Approved", icon: Check, tone: "rv:bg-approve-soft rv:text-approve-text" },
  CHANGES_REQUESTED: { label: "Changes requested", icon: FileDiff, tone: "rv:bg-needs-soft rv:text-needs-text" },
  COMMENTED: { label: "Commented", icon: MessageSquare, tone: "rv:bg-routine-soft rv:text-routine-text" },
  DISMISSED: { label: "Dismissed", icon: CircleSlash, tone: "rv:bg-sunken rv:text-muted" },
};
const WAITING = { label: "Waiting for a review", icon: Clock, tone: "rv:bg-sunken rv:text-subtle" };

/**
 * Making a new round for the commits that came in since this one, where the host can: the button,
 * then how it goes.
 */
export function Recheck() {
  const { newRound } = useReview();
  if (!newRound) return null;
  const { state } = newRound;
  if (state.kind === "running") {
    return (
      <span className="rv:inline-flex rv:min-w-0 rv:items-center rv:gap-2 rv:text-[13px] rv:text-muted" role="status">
        <LoaderCircle className="rv:size-4 rv:shrink-0 rv:animate-spin rv:text-accent" aria-hidden />
        <span className="rv:truncate">{state.step ?? "Re-checking the new commits…"}</span>
      </span>
    );
  }
  return (
    <Button size="sm" onClick={newRound.start} icon={<RefreshCw className="rv:size-3.5" aria-hidden />}>
      {state.kind === "failed" ? "Try the re-check again" : "Re-check the new commits"}
    </Button>
  );
}

/** How tall a review's text starts at most, in pixels. */
const CUT = 144;

/** A review's own text: a long one starts cut short and slides open. */
function ReviewText({ body }: { body: string }) {
  const inner = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [all, setAll] = useState(false);
  // Long is what wouldn't fit, with some room to spare: cutting off a line or two hides nothing.
  useLayoutEffect(() => {
    setLong((inner.current?.scrollHeight ?? 0) > CUT + 48);
  }, [body]);
  const cut = long && !all;
  return (
    <div className="rv:pt-2">
      <motion.div
        initial={false}
        animate={{ height: cut ? CUT : "auto" }}
        transition={EASE}
        className="rv:relative rv:overflow-hidden"
      >
        <div ref={inner}>
          <Markdown from="others" className="rv:text-[13px]">
            {body}
          </Markdown>
        </div>
        <div
          className={cx(
            "rv:pointer-events-none rv:absolute rv:inset-x-0 rv:bottom-0 rv:h-14 rv:bg-linear-to-t rv:from-surface rv:transition-opacity rv:duration-200",
            cut ? "rv:opacity-100" : "rv:opacity-0"
          )}
          aria-hidden
        />
      </motion.div>
      {long && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll((a) => !a)}
          className="rv:mt-1 rv:inline-flex rv:items-center rv:gap-1 rv:text-xs rv:text-muted rv:transition-colors rv:hover:text-fg"
        >
          {all ? "Show less" : "Show all"}
          <ChevronDown className={cx("rv:size-3.5 rv:transition-transform", all && "rv:rotate-180")} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** On which commit a review was given, counted from the PR's newest. */
const commitsAgo = (since: number) => (since === 0 ? "on the newest commit" : `${plural(since, "commit")} ago`);

function Tile({ tile }: { tile: ReviewerTile }) {
  const { review, who } = tile;
  const name = "login" in who ? who.login : who.team;
  const verdict = tile.verdict ? VERDICT[tile.verdict] : WAITING;
  const Icon = verdict.icon;
  return (
    <li className="rv:grid rv:grid-cols-[auto_minmax(0,1fr)] rv:gap-x-3 rv:rounded-lg rv:border rv:border-line rv:bg-surface rv:px-4 rv:py-3">
      {/* The verdict, carried by its colour, and who gave it. */}
      <span className="rv:flex rv:items-center rv:self-center">
        <span
          className={cx(
            "rv:relative rv:z-1 rv:flex rv:size-8 rv:items-center rv:justify-center rv:rounded-full rv:ring-2 rv:ring-surface",
            verdict.tone
          )}
        >
          <Icon className="rv:size-4" aria-hidden />
        </span>
        <span className="rv:-ml-1.5 rv:flex">
          <Avatar who={who} size={32} />
        </span>
      </span>
      <div className="rv:min-w-0 rv:self-center">
        <div className="rv:flex rv:min-w-0 rv:flex-wrap rv:items-center rv:gap-x-2">
          <span className="rv:truncate rv:text-sm rv:font-medium rv:text-fg">{name}</span>
          <span className="rv:text-sm rv:text-muted">{verdict.label}</span>
          {tile.verdict && tile.asked !== null && <GitHubTag tone="needs">Asked again</GitHubTag>}
        </div>
        <p className="rv:text-xs rv:text-muted">
          {review ? (
            <>
              <a
                href={review.url}
                target="_blank"
                rel="noreferrer"
                title={when(review.at)}
                className="rv:hover:text-fg rv:hover:underline"
              >
                {ago(review.at)}
              </a>
              {" · "}
              {commitsAgo(review.commitsSince)}
            </>
          ) : tile.verdict ? (
            "Earlier than the history here, see GitHub"
          ) : tile.asked ? (
            <span title={when(tile.asked)}>asked {ago(tile.asked)}</span>
          ) : null}
        </p>
      </div>
      {review?.body && (
        <div className="rv:col-start-2">
          <ReviewText body={review.body} />
        </div>
      )}
    </li>
  );
}

/** Everyone who reviewed the PR or was asked to: the signed-in user first, then the others, newest review first. */
export function Reviewers({ review, author }: { review: GitHubReview; author: string }) {
  const tiles = reviewerTiles(review.history ?? [], {
    ...(review.pr ? { reviewers: review.pr.reviewers } : {}),
    ...(review.pr?.reviewRequestedAt ? { requestedAt: review.pr.reviewRequestedAt } : {}),
    author,
    viewer: review.viewer,
  });
  const mine = tiles.find((t) => t.mine);
  const others = tiles.filter((t) => !t.mine);
  return (
    <>
      {mine && (
        <section className="rv:space-y-3">
          <SectionTitle>Your review on GitHub</SectionTitle>
          <ul>
            <Tile tile={mine} />
          </ul>
        </section>
      )}
      {others.length > 0 && (
        <section className="rv:space-y-3">
          <SectionTitle>{mine ? "Other reviews" : "Reviews"}</SectionTitle>
          <ul className="rv:space-y-2">
            {others.map((tile) => (
              <Tile key={tile.key} tile={tile} />
            ))}
          </ul>
          {(review.historyOmitted ?? 0) > 0 && (
            <p className="rv:text-[13px] rv:text-muted">Older reviews are only on GitHub.</p>
          )}
        </section>
      )}
    </>
  );
}
