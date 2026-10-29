import { CloudOff, GitPullRequest } from "lucide-react";
import type { ReactNode } from "react";
import { progress } from "../model/answers";
import { Button } from "../primitives/Button";
import { SegmentedControl } from "../primitives/SegmentedControl";
import { useReview } from "../state/context";
import { LayerTabs } from "./LayerTabs";

/** The one bar on top: which PR, which layer, how far along, and the view settings. */
export function TopBar({ actions }: { actions?: ReactNode }) {
  const { model, answers, diffMode, setDiffMode, setHelpOpen, seen, sync } = useReview();
  const { pr, round } = model.bundle;
  const counts = progress(model, answers, (id) => seen(id) !== undefined);
  return (
    <header className="or:flex or:h-14 or:shrink-0 or:items-center or:gap-4 or:border-b or:border-line or:px-4">
      <div className="or:flex or:min-w-0 or:flex-1 or:items-center or:gap-2 or:text-[13px]">
        <a
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          className="or:inline-flex or:shrink-0 or:items-center or:gap-1.5 or:text-muted or:hover:text-accent or:transition-colors"
        >
          <GitPullRequest className="or:size-4" aria-hidden />#{pr.number}
        </a>
        <span className="or:min-w-0 or:truncate or:font-medium" title={pr.title}>
          {pr.title}
        </span>
        {round.number > 1 && <span className="or:shrink-0 or:text-muted">· round {round.number}</span>}
      </div>
      <LayerTabs />
      <div className="or:flex or:flex-1 or:items-center or:justify-end or:gap-3">
        {sync.state === "failed" && (
          <span className="or:flex or:text-needs-text" title={`Viewed files aren't synced with GitHub: ${sync.error}`}>
            <CloudOff className="or:size-4" aria-hidden />
            <span className="or:sr-only">Viewed files aren't synced with GitHub: {sync.error}</span>
          </span>
        )}
        <span
          className="or:hidden or:text-xs or:whitespace-nowrap or:text-muted or:xl:inline"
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
