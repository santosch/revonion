import { GitPullRequest } from "lucide-react";
import type { ReactNode } from "react";
import { progress } from "../model/answers";
import { Avatar } from "../primitives/Avatar";
import { Button } from "../primitives/Button";
import { PrSignals, PrStateTag, Reviewers } from "../primitives/PrSignals";
import { SegmentedControl } from "../primitives/SegmentedControl";
import { useReview } from "../state/context";
import { LayerLogo } from "./LayerLogo";
import { layerOf } from "../model/path";
import { SyncNotice } from "./SyncNotice";
import { DiffMenu } from "./DiffMenu";

/** Where the logo leads (the host's list of reviews, say), and what it says there. */
export interface Home {
  label: string;
  onClick: () => void;
}

/**
 * The one bar on top: which PR (by whom, where it stands on GitHub), which layer, how far along,
 * and the view settings. What GitHub shows now comes with the review read from it; without
 * GitHub, what the review knows.
 */
export function TopBar({ actions, home }: { actions?: ReactNode; home?: Home | undefined }) {
  const { model, answers, diffMode, setDiffMode, diffModeHere, setHelpOpen, seen, step, github } = useReview();
  const { pr, round } = model.bundle;
  const listing = github.review?.pr;
  const author = listing?.author ?? { login: pr.author, avatarUrl: "" };
  const counts = progress(model, answers, (id) => seen(id) !== undefined);
  return (
    <header className="rv:flex rv:h-14 rv:shrink-0 rv:items-center rv:gap-4 rv:border-b rv:border-line rv:px-4">
      <div className="rv:flex rv:min-w-0 rv:flex-1 rv:items-center rv:gap-2 rv:text-[13px]">
        {home ? (
          <button
            type="button"
            onClick={home.onClick}
            title={home.label}
            aria-label={home.label}
            className="rv:mr-1 rv:shrink-0 rv:rounded-md rv:transition-opacity rv:hover:opacity-75"
          >
            <LayerLogo layer={layerOf(step)} className="rv:size-7" />
          </button>
        ) : (
          <LayerLogo layer={layerOf(step)} className="rv:mr-1 rv:size-7 rv:shrink-0" />
        )}
        <span title={`By ${author.login}`} className="rv:shrink-0">
          <Avatar who={author} size={22} />
        </span>
        <a
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          className="rv:inline-flex rv:shrink-0 rv:items-center rv:gap-1.5 rv:text-muted rv:transition-colors rv:hover:text-accent"
        >
          <GitPullRequest className="rv:size-4" aria-hidden />#{pr.number}
        </a>
        <span className="rv:min-w-0 rv:truncate rv:font-medium" title={`${pr.title}, by ${author.login}`}>
          {pr.title}
        </span>
        <PrStateTag state={listing?.state} draft={listing?.isDraft ?? pr.isDraft} />
        {round.number > 1 && <span className="rv:shrink-0 rv:text-muted">· round {round.number}</span>}
        {listing && (
          <span className="rv:hidden rv:shrink-0 rv:text-muted rv:2xl:inline" title={`${listing.changedFiles} files`}>
            <span className="rv:font-mono rv:text-[12px] rv:text-add">+{listing.additions.toLocaleString("en")}</span>{" "}
            <span className="rv:font-mono rv:text-[12px] rv:text-del">−{listing.deletions.toLocaleString("en")}</span>
          </span>
        )}
      </div>
      <div className="rv:flex rv:shrink-0 rv:items-center rv:justify-end rv:gap-3">
        {listing && (
          <>
            <PrSignals listing={listing} />
            <Reviewers reviewers={listing.reviewers} />
          </>
        )}
        <SyncNotice />
        <span
          className="rv:hidden rv:text-xs rv:whitespace-nowrap rv:text-muted rv:xl:inline"
          title="Decisions made and groups seen (here or viewed on GitHub)"
        >
          {counts.questions.answered}/{counts.questions.total} decided · {counts.groups.visited}/{counts.groups.total}{" "}
          seen
        </span>
        {diffModeHere && (
          <SegmentedControl
            label="Diff view"
            value={diffMode}
            onChange={setDiffMode}
            segments={[
              { value: "split", label: "Split", title: "Side by side (d)" },
              { value: "unified", label: "Unified", title: "Unified (d)" },
            ]}
          />
        )}
        <DiffMenu />
        <Button
          variant="quiet"
          size="sm"
          onClick={() => setHelpOpen(true)}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
        >
          ?
        </Button>
        {actions}
      </div>
    </header>
  );
}
