import type { GitHubReview, Person, ReviewVerdict } from "@revonion/schema";
import {
  Check,
  CircleSlash,
  Eye,
  FileDiff,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequestArrow,
  GitPullRequestClosed,
  GitPullRequestDraft,
  MessageSquare,
  Upload,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { GitHubTag } from "../code/GitHubThread";
import { historyRows, standing, type HistoryRow } from "../model/history";
import { Avatar } from "../primitives/Avatar";
import { SectionTitle } from "../primitives/Typography";
import { ago, when } from "../time";
import { cx, plural } from "../util";

// Where the reviewer stands on the PR, and its history on GitHub: who reviewed it when and how,
// the commits in between, who was asked. What was said is on the PR's conversation and at the
// code; here it's only counted.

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
    <div className={cx("rv:flex rv:items-center rv:gap-3 rv:rounded-lg rv:px-4 rv:py-3", verdict.soft)} role="status">
      <span
        className={cx(
          "rv:flex rv:size-8 rv:shrink-0 rv:items-center rv:justify-center rv:rounded-full rv:bg-surface",
          verdict.tone
        )}
      >
        <Icon className="rv:size-4.5" aria-hidden />
      </span>
      <span className="rv:min-w-0">
        <span className={cx("rv:block rv:text-base rv:font-semibold", verdict.tone)}>{YOUR_VERDICT[mine.verdict]}</span>
        <span className="rv:block rv:text-[13px] rv:text-muted">
          <a href={mine.url} target="_blank" rel="noreferrer" title={when(mine.at)} className="rv:hover:underline">
            {ago(mine.at)}
          </a>
          , {on}. {since}
        </span>
      </span>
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

function Row({ row }: { row: HistoryRow }) {
  let marker: ReactNode;
  let text: ReactNode;
  let mine = false;
  switch (row.kind) {
    case "commits":
      marker = <GitCommitHorizontal className="rv:size-4 rv:text-subtle" aria-hidden />;
      text = (
        <>
          <Faces people={row.authors} />
          <span>
            {plural(row.count, "commit")} by {names(row.authors)}
          </span>
          {row.reviewed && <GitHubTag>Reviewed here</GitHubTag>}
          {row.newer && <GitHubTag tone="needs">New since this review</GitHubTag>}
        </>
      );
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
      const said = row.comments + (row.said ? 1 : 0);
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
      text = (
        <>
          <span className="rv:font-medium rv:text-fg">{row.mine ? "You" : row.author.login}</span>
          <span className={cx(row.verdict !== "COMMENTED" && "rv:font-medium", verdict.tone)}>{verdict.did}</span>
          {said > 0 && (
            <span className="rv:inline-flex rv:items-center rv:gap-1" title={plural(said, "comment")}>
              <MessageSquare className="rv:size-3" aria-hidden />
              {said}
            </span>
          )}
        </>
      );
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
    <li className="rv:relative rv:flex rv:min-h-9 rv:items-center rv:gap-3 rv:py-1">
      <span className="rv:z-10 rv:flex rv:size-7 rv:shrink-0 rv:items-center rv:justify-center rv:rounded-full rv:bg-canvas">
        {marker}
      </span>
      <span
        className={cx(
          "rv:flex rv:min-w-0 rv:flex-1 rv:flex-wrap rv:items-center rv:gap-x-2 rv:gap-y-1 rv:text-[13px] rv:text-muted",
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
      </span>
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
