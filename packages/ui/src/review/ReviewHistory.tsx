import type { GitHubReview, Person, ReviewVerdict } from "@revonion/schema";
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleSlash,
  Eye,
  FileDiff,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequestArrow,
  GitPullRequestClosed,
  GitPullRequestDraft,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  Upload,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { excerpt, historyRows, standing, type HistoryRow } from "../model/history";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { SectionTitle } from "../primitives/Typography";
import { useReview } from "../state/context";
import { ago, when } from "../time";
import { cx, plural } from "../util";

// Where the reviewer stands on the PR, and its history on GitHub: who reviewed it when and how,
// the commits in between, who was asked. What was said is on the PR's conversation and at the
// code: here it's counted, and a click goes there.

const VERDICT: Record<ReviewVerdict, { did: string; icon: LucideIcon; tone: string; soft: string }> = {
  APPROVED: { did: "approved", icon: Check, tone: "rv:text-approve-text", soft: "rv:bg-approve-soft" },
  CHANGES_REQUESTED: {
    did: "requested changes",
    icon: FileDiff,
    tone: "rv:text-needs-text",
    soft: "rv:bg-needs-soft",
  },
  COMMENTED: { did: "reviewed", icon: Eye, tone: "rv:text-muted", soft: "rv:bg-sunken" },
  DISMISSED: { did: "reviewed (dismissed)", icon: CircleSlash, tone: "rv:text-muted", soft: "rv:bg-sunken" },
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

function Faces({ people }: { people: (Person | { team: string })[] }) {
  return (
    <span className="rv:inline-flex rv:-space-x-1 rv:align-middle">
      {people.slice(0, 6).map((who) => (
        <span
          key={"login" in who ? who.login : who.team}
          title={"login" in who ? who.login : who.team}
          className="rv:rounded-full rv:ring-2 rv:ring-canvas"
        >
          <Avatar who={who} size={18} />
        </span>
      ))}
    </span>
  );
}

const names = (people: (Person | { team: string })[]) =>
  people.map((who) => ("login" in who ? who.login : who.team)).join(", ");

const EVENT: Record<"force-pushed" | "ready" | "draft" | "merged" | "closed" | "reopened", [string, LucideIcon]> = {
  "force-pushed": ["force-pushed the branch", Upload],
  "ready": ["marked it ready for review", GitPullRequestArrow],
  "draft": ["turned it into a draft", GitPullRequestDraft],
  "merged": ["merged it", GitMerge],
  "closed": ["closed it", GitPullRequestClosed],
  "reopened": ["reopened it", GitPullRequestArrow],
};

/** Commits shown of a run before the rest folds away. */
const SHOWN_COMMITS = 3;

/** A run's commits, with the first line of their message; the newest show, the rest fold. */
function Commits({ row }: { row: Extract<HistoryRow, { kind: "commits" }> }) {
  const [all, setAll] = useState(false);
  const hidden = all ? 0 : Math.max(0, row.commits.length - SHOWN_COMMITS);
  return (
    <ul className="rv:space-y-0.5 rv:pt-1">
      {hidden > 0 && (
        <li>
          <button
            type="button"
            onClick={() => setAll(true)}
            className="rv:text-xs rv:text-accent rv:transition-colors rv:hover:underline"
          >
            {plural(hidden, "earlier commit")}
          </button>
        </li>
      )}
      {row.commits.slice(hidden).map((commit) => (
        <li key={commit.oid} className="rv:flex rv:min-w-0 rv:items-baseline rv:gap-2 rv:text-xs">
          <a
            href={commit.url}
            target="_blank"
            rel="noreferrer"
            className="rv:shrink-0 rv:font-mono rv:text-subtle rv:transition-colors rv:hover:text-accent"
          >
            {commit.oid.slice(0, 7)}
          </a>
          <span className="rv:min-w-0 rv:truncate rv:text-fg" title={commit.headline}>
            {commit.headline}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A review's comments on code, each a way to where it shows in the review. */
function ReviewComments({ reviewId }: { reviewId: string }) {
  const { github, reveal } = useReview();
  const said = (github.review?.threads ?? []).flatMap((thread) =>
    thread.comments.filter((c) => c.reviewId === reviewId).map((comment) => ({ thread, comment }))
  );
  if (said.length === 0) {
    return <p className="rv:pt-1 rv:text-xs rv:text-muted">Its comments are only on GitHub.</p>;
  }
  return (
    <ul className="rv:space-y-0.5 rv:pt-1">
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

function Row({ row }: { row: HistoryRow }) {
  const { reveal } = useReview();
  const [open, setOpen] = useState(false);
  let marker: ReactNode;
  let text: ReactNode;
  let more: ReactNode = null;
  let mine = false;
  switch (row.kind) {
    case "commits":
      marker = <GitCommitHorizontal className="rv:size-4 rv:text-subtle" aria-hidden />;
      text = (
        <>
          <Faces people={row.authors} />
          <span>
            {plural(row.commits.length, "commit")} by {names(row.authors)}
          </span>
          {row.reviewed && <GitHubTag>Reviewed here</GitHubTag>}
          {row.newer && <GitHubTag tone="needs">New since this review</GitHubTag>}
        </>
      );
      more = <Commits row={row} />;
      break;
    case "requested":
      marker = <UserPlus className="rv:size-4 rv:text-subtle" aria-hidden />;
      text = (
        <>
          {row.by && <span className="rv:font-medium rv:text-fg">{row.by.login}</span>}
          <span>asked</span>
          <Faces people={row.reviewers} />
          <span title={names(row.reviewers)}>{plural(row.reviewers.length, "reviewer")}</span>
        </>
      );
      break;
    case "review": {
      const verdict = VERDICT[row.verdict];
      const Icon = verdict.icon;
      mine = row.mine;
      marker = (
        <span className="rv:relative">
          <Avatar who={row.author} size={22} />
          <span
            className={cx(
              "rv:absolute rv:-right-1 rv:-bottom-1 rv:flex rv:size-3.5 rv:items-center rv:justify-center rv:rounded-full rv:ring-2 rv:ring-canvas",
              verdict.soft,
              verdict.tone
            )}
          >
            <Icon className="rv:size-2.5" strokeWidth={3} aria-hidden />
          </span>
        </span>
      );
      const chip =
        "rv:inline-flex rv:items-center rv:gap-1 rv:rounded-md rv:px-1.5 rv:py-0.5 rv:text-xs rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg";
      text = (
        <>
          <span className="rv:font-medium rv:text-fg">{row.mine ? "You" : row.author.login}</span>
          <span className={cx(row.verdict !== "COMMENTED" && "rv:font-medium", verdict.tone)}>{verdict.did}</span>
          {row.said && (
            <button type="button" onClick={() => reveal({ post: row.id, url: row.url })} className={chip}>
              Its text <ArrowRight className="rv:size-3" aria-hidden />
            </button>
          )}
          {row.comments > 0 && (
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={chip}>
              <MessageSquare className="rv:size-3" aria-hidden />
              {plural(row.comments, "comment")}
              <ChevronRight className={cx("rv:size-3 rv:transition-transform", open && "rv:rotate-90")} aria-hidden />
            </button>
          )}
        </>
      );
      more = open ? <ReviewComments reviewId={row.id} /> : null;
      break;
    }
    default: {
      const [did, Icon] = EVENT[row.kind];
      marker = <Icon className="rv:size-4 rv:text-subtle" aria-hidden />;
      text = (
        <>
          {row.by && <span className="rv:font-medium rv:text-fg">{row.by.login}</span>}
          <span>{did}</span>
        </>
      );
    }
  }
  const at = <span title={when(row.at)}>{ago(row.at)}</span>;
  return (
    <li className="rv:relative rv:flex rv:gap-3 rv:py-1">
      <span className="rv:z-10 rv:flex rv:size-7 rv:shrink-0 rv:items-center rv:justify-center rv:rounded-full rv:bg-canvas">
        {marker}
      </span>
      <div className="rv:min-w-0 rv:flex-1 rv:pt-1">
        <div
          className={cx(
            "rv:flex rv:min-w-0 rv:flex-wrap rv:items-center rv:gap-x-2 rv:gap-y-1 rv:text-[13px] rv:text-muted",
            mine && "rv:text-fg"
          )}
        >
          {text}
          <span className="rv:text-subtle">·</span>
          {row.kind === "review" ? (
            <a href={row.url} target="_blank" rel="noreferrer" className="rv:hover:underline">
              {at}
            </a>
          ) : (
            at
          )}
        </div>
        {more}
      </div>
    </li>
  );
}

/** The PR's history on GitHub, oldest first. */
export function ReviewHistory({ review, reviewed }: { review: GitHubReview; reviewed: string }) {
  const rows = historyRows(review.history ?? [], reviewed);
  if (rows.length === 0) return null;
  const omitted = review.historyOmitted ?? 0;
  return (
    <section className="rv:space-y-3">
      <SectionTitle>History on GitHub</SectionTitle>
      {omitted > 0 && (
        <p className="rv:text-[13px] rv:text-muted">
          {omitted} older {omitted === 1 ? "entry is" : "entries are"} only on GitHub.
        </p>
      )}
      <ol className="rv:relative rv:before:absolute rv:before:inset-y-3 rv:before:left-3.5 rv:before:w-px rv:before:bg-line">
        {rows.map((row) => (
          <Row key={row.key} row={row} />
        ))}
      </ol>
    </section>
  );
}
