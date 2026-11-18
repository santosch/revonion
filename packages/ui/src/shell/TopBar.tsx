import { GitPullRequest } from "lucide-react";
import type { ReactNode } from "react";
import { progress } from "../model/answers";
import { Button } from "../primitives/Button";
import { SegmentedControl } from "../primitives/SegmentedControl";
import { useReview } from "../state/context";
import { LayerLogo } from "./LayerLogo";
import { layerOf } from "../model/path";
import { SyncNotice } from "./SyncNotice";

/** The one bar on top: which PR, which layer, how far along, and the view settings. */
export function TopBar({ actions }: { actions?: ReactNode }) {
  const { model, answers, diffMode, setDiffMode, setHelpOpen, seen, step } = useReview();
  const { pr, round } = model.bundle;
  const counts = progress(model, answers, (id) => seen(id) !== undefined);
  return (
    <header className="rv:flex rv:h-14 rv:shrink-0 rv:items-center rv:gap-4 rv:border-b rv:border-line rv:px-4">
      <div className="rv:flex rv:min-w-0 rv:flex-1 rv:items-center rv:gap-2 rv:text-[13px]">
        <LayerLogo layer={layerOf(step)} className="rv:mr-1 rv:size-7 rv:shrink-0" />
        <a
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          className="rv:inline-flex rv:shrink-0 rv:items-center rv:gap-1.5 rv:text-muted rv:transition-colors rv:hover:text-accent"
        >
          <GitPullRequest className="rv:size-4" aria-hidden />#{pr.number}
        </a>
        <span className="rv:min-w-0 rv:truncate rv:font-medium" title={pr.title}>
          {pr.title}
        </span>
        {round.number > 1 && <span className="rv:shrink-0 rv:text-muted">· round {round.number}</span>}
      </div>
      <div className="rv:flex rv:flex-1 rv:items-center rv:justify-end rv:gap-3">
        <SyncNotice />
        <span
          className="rv:hidden rv:text-xs rv:whitespace-nowrap rv:text-muted rv:xl:inline"
          title="Decisions made and groups seen (here or viewed on GitHub)"
        >
          {counts.questions.answered}/{counts.questions.total} decided · {counts.groups.visited}/{counts.groups.total}{" "}
          seen
        </span>
        <SegmentedControl
          label="Diff view"
          value={diffMode}
          onChange={setDiffMode}
          segments={[
            { value: "split", label: "Split", title: "Side by side (d)" },
            { value: "unified", label: "Unified", title: "Unified (d)" },
          ]}
        />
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
