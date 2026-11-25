import type { GitHubReview, ReviewVerdict } from "@revonion/schema";
import {
  Check,
  ChevronRight,
  CircleSlash,
  Clock,
  Eye,
  FileDiff,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { excerpt, reviewerTiles, standing, type ReviewerTile } from "../model/history";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { Markdown } from "../primitives/Markdown";
import { SectionTitle } from "../primitives/Typography";
import { useReview } from "../state/context";
import { ago, when } from "../time";
import { cx, plural } from "../util";

// Where the reviewer stands on the PR, and where everyone asked to review it stands: their
// verdict, when, on which commit, and what they wrote with it. Their comments on code are a
// click away, where they show in the review.

const VERDICT: Record<ReviewVerdict, { label: string; icon: LucideIcon; tone: string; soft: string }> = {
  APPROVED: { label: "Approved", icon: Check, tone: "rv:text-approve-text", soft: "rv:bg-approve-soft" },
  CHANGES_REQUESTED: {
    label: "Changes requested",
    icon: FileDiff,
    tone: "rv:text-needs-text",
    soft: "rv:bg-needs-soft",
  },
  COMMENTED: { label: "Commented", icon: Eye, tone: "rv:text-muted", soft: "rv:bg-sunken" },
  DISMISSED: { label: "Dismissed", icon: CircleSlash, tone: "rv:text-muted", soft: "rv:bg-sunken" },
};

const YOUR_VERDICT: Record<ReviewVerdict, string> = {
  APPROVED: "You approved this PR",
  CHANGES_REQUESTED: "You requested changes",
  COMMENTED: "You reviewed it, without a verdict",
  DISMISSED: "Your review was dismissed",
};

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

/** The signed-in user's verdict on the PR, as GitHub counts it; nothing before they gave one. */
export function YourVerdict({ review, reviewed }: { review: GitHubReview; reviewed: string }) {
  const mine = standing(review.history ?? [], reviewed);
  if (!mine) return null;
  const verdict = VERDICT[mine.verdict];
  const Icon = verdict.icon;
  // On which commit, and whether the PR moved on since.
  const on = mine.onReviewed ? "on the commit reviewed here" : "on another commit than the one reviewed here";
  const since =
    mine.commitsSince === 0 ? "No commits came in since." : `${plural(mine.commitsSince, "commit")} came in since.`;
  return (
    <div
      className={cx(
        "rv:flex rv:flex-wrap rv:items-center rv:gap-x-3 rv:gap-y-2 rv:rounded-lg rv:px-4 rv:py-3",
        verdict.soft
      )}
      role="status"
    >
      <span
        className={cx(
          "rv:flex rv:size-8 rv:shrink-0 rv:items-center rv:justify-center rv:rounded-full rv:bg-surface",
          verdict.tone
        )}
      >
        <Icon className="rv:size-4.5" aria-hidden />
      </span>
      <span className="rv:min-w-0 rv:flex-1">
        <span className={cx("rv:block rv:text-base rv:font-semibold", verdict.tone)}>{YOUR_VERDICT[mine.verdict]}</span>
        <span className="rv:block rv:text-[13px] rv:text-muted">
          <a href={mine.url} target="_blank" rel="noreferrer" title={when(mine.at)} className="rv:hover:underline">
            {ago(mine.at)}
          </a>
          , {on}. {since}
        </span>
      </span>
      {mine.onReviewed && mine.commitsSince > 0 && <Recheck />}
    </div>
  );
}

/** A review's comments on code, each a way to where it shows in the review. */
function ReviewComments({ reviewId }: { reviewId: string }) {
  const { github, reveal } = useReview();
  const said = (github.review?.threads ?? []).flatMap((thread) =>
    thread.comments.filter((c) => c.reviewId === reviewId).map((comment) => ({ thread, comment }))
  );
  if (said.length === 0) {
    return <p className="rv:pt-2 rv:text-xs rv:text-muted">Its comments are only on GitHub.</p>;
  }
  return (
    <ul className="rv:space-y-0.5 rv:pt-2">
      {said.map(({ thread, comment }) => {
        const at = thread.at && thread.at !== "file" ? `:${thread.at.endLine}` : "";
        return (
          <li key={comment.id}>
            <button
              type="button"
              onClick={() => reveal({ thread: thread.id })}
              className="rv:group rv:flex rv:w-full rv:min-w-0 rv:items-baseline rv:gap-2 rv:text-left rv:text-xs"
            >
              <span className="rv:shrink-0 rv:font-mono rv:text-subtle rv:group-hover:text-accent">
                {thread.path.split("/").at(-1)}
                {at}
              </span>
              <span className="rv:min-w-0 rv:truncate rv:text-fg rv:group-hover:underline">
                {excerpt(comment.body)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A review's own text: long ones start cut short. */
function ReviewText({ body }: { body: string }) {
  const long = body.length > 500 || body.split("\n").length > 8;
  const [all, setAll] = useState(false);
  const cut = long && !all;
  return (
    <div className="rv:pt-2">
      <div className={cx(cut && "rv:max-h-36 rv:overflow-hidden rv:mask-b-from-60% rv:mask-b-to-100%")}>
        <Markdown from="others" className="rv:text-[13px]">
          {body}
        </Markdown>
      </div>
      {long && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          className="rv:pt-1 rv:text-xs rv:text-accent rv:transition-colors rv:hover:underline"
        >
          {all ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

/** On which commit a review was given, counted from the PR's newest. */
const commitsAgo = (since: number) => (since === 0 ? "on the newest commit" : `${plural(since, "commit")} ago`);

function Tile({ tile }: { tile: ReviewerTile }) {
  const [open, setOpen] = useState(false);
  const { review, who } = tile;
  const name = "login" in who ? who.login : who.team;
  const verdict = review && VERDICT[review.verdict];
  const Icon = verdict?.icon ?? Clock;
  return (
    <li className="rv:flex rv:gap-3 rv:rounded-lg rv:border rv:border-line rv:bg-surface rv:px-4 rv:py-3">
      <Avatar who={who} size={32} />
      <div className="rv:min-w-0 rv:flex-1">
        <div className="rv:flex rv:min-w-0 rv:flex-wrap rv:items-center rv:gap-x-2 rv:gap-y-1">
          <span className="rv:truncate rv:text-sm rv:font-medium rv:text-fg">{name}</span>
          {tile.mine && <GitHubTag>You</GitHubTag>}
          <span
            className={cx(
              "rv:inline-flex rv:items-center rv:gap-1 rv:rounded-md rv:px-1.5 rv:py-0.5 rv:text-xs rv:font-medium",
              verdict ? cx(verdict.soft, verdict.tone) : "rv:bg-sunken rv:text-muted"
            )}
          >
            <Icon className="rv:size-3.5" aria-hidden />
            {verdict?.label ?? "Waiting for a review"}
          </span>
          {review && tile.asked !== null && <GitHubTag tone="needs">Asked again</GitHubTag>}
          <span className="rv:ml-auto rv:shrink-0 rv:text-xs rv:text-subtle">
            {review ? (
              <a
                href={review.url}
                target="_blank"
                rel="noreferrer"
                title={when(review.at)}
                className="rv:hover:underline"
              >
                {ago(review.at)}
              </a>
            ) : tile.asked ? (
              <span title={when(tile.asked)}>asked {ago(tile.asked)}</span>
            ) : null}
          </span>
        </div>
        {review && (
          <div className="rv:flex rv:flex-wrap rv:items-center rv:gap-x-2 rv:pt-0.5 rv:text-xs rv:text-muted">
            <span>{commitsAgo(review.commitsSince)}</span>
            {review.comments > 0 && (
              <>
                <span className="rv:text-subtle">·</span>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpen((o) => !o)}
                  className="rv:inline-flex rv:items-center rv:gap-1 rv:transition-colors rv:hover:text-fg"
                >
                  <MessageSquare className="rv:size-3" aria-hidden />
                  {plural(review.comments, "comment")} on code
                  <ChevronRight
                    className={cx("rv:size-3 rv:transition-transform", open && "rv:rotate-90")}
                    aria-hidden
                  />
                </button>
              </>
            )}
          </div>
        )}
        {review?.body && <ReviewText body={review.body} />}
        {review && open && <ReviewComments reviewId={review.id} />}
      </div>
    </li>
  );
}

/** Everyone who reviewed the PR or was asked to: newest review first, then those still waited for. */
export function Reviewers({ review, author }: { review: GitHubReview; author: string }) {
  const tiles = reviewerTiles(review.history ?? [], review.pr?.reviewers, author);
  if (tiles.length === 0) return null;
  return (
    <section className="rv:space-y-3">
      <SectionTitle>Reviewers</SectionTitle>
      {(review.historyOmitted ?? 0) > 0 && (
        <p className="rv:text-[13px] rv:text-muted">Older reviews are only on GitHub.</p>
      )}
      <ul className="rv:space-y-2">
        {tiles.map((tile) => (
          <Tile key={tile.key} tile={tile} />
        ))}
      </ul>
    </section>
  );
}
