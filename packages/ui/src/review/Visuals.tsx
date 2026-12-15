import type { Visual } from "@revonion/schema";
import { ExternalLink, ImageOff, Maximize2 } from "lucide-react";
import { useState } from "react";
import { DiagramLegend } from "../diagrams/DiagramLegend";
import { FlowDiagram } from "../diagrams/FlowDiagram";
import { SequenceDiagram } from "../diagrams/SequenceDiagram";
import { useReview } from "../state/context";
import { FULL_BLEED, PAGE_INSET } from "../primitives/layout";
import { ZoomableImage } from "../primitives/ZoomableImage";
import { ZoomDialog } from "../primitives/ZoomDialog";
import { cx } from "../util";

type Screenshot = Extract<Visual, { kind: "screenshot" }>;
type Diagram = Extract<Visual, { kind: "flow-diagram" | "sequence-diagram" }>;

function ScreenshotFigure({ screenshot }: { screenshot: Screenshot }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="rv:space-y-2">
      {failed ? (
        // An image that isn't embedded, from a private repository, only loads when signed in to GitHub.
        <a
          href={screenshot.source ?? screenshot.url}
          target="_blank"
          rel="noreferrer"
          className="rv:flex rv:h-40 rv:flex-col rv:items-center rv:justify-center rv:gap-2 rv:rounded-lg rv:border rv:border-dashed rv:border-line-strong rv:text-muted rv:transition-colors rv:hover:text-accent"
        >
          <ImageOff className="rv:size-5" aria-hidden />
          <span className="rv:inline-flex rv:items-center rv:gap-1 rv:text-xs">
            Couldn't load the image. Open it on GitHub <ExternalLink className="rv:size-3" aria-hidden />
          </span>
        </a>
      ) : (
        <ZoomableImage
          src={screenshot.url}
          alt={screenshot.alt}
          source={screenshot.source}
          onError={() => setFailed(true)}
          className="rv:w-full rv:rounded-lg rv:shadow-[0_0_0_1px_var(--rv-line)]"
        />
      )}
      {screenshot.caption && <figcaption className="rv:text-[13px] rv:text-muted">{screenshot.caption}</figcaption>}
    </figure>
  );
}

/** The diagram itself; `natural` at its own size, for the full-screen view. */
function DiagramDrawing({
  diagram,
  onOpenGroup,
  natural = false,
}: {
  diagram: Diagram;
  onOpenGroup: (groupId: string) => void;
  natural?: boolean;
}) {
  return diagram.kind === "flow-diagram" ? (
    <FlowDiagram diagram={diagram} onOpenGroup={onOpenGroup} natural={natural} />
  ) : (
    <SequenceDiagram diagram={diagram} onOpenGroup={onOpenGroup} natural={natural} />
  );
}

/**
 * A diagram across the full width of the content area; its title, caption and legend stay in the
 * column. It opens full screen to pan and zoom.
 */
function DiagramFigure({ diagram, onOpenGroup }: { diagram: Diagram; onOpenGroup: (groupId: string) => void }) {
  const [full, setFull] = useState(false);
  return (
    <figure className="rv:space-y-4">
      <div className="rv:flex rv:items-start rv:justify-between rv:gap-4">
        <figcaption className="rv:space-y-0.5">
          <span className="rv:block rv:font-medium">{diagram.title}</span>
          {diagram.caption && <span className="rv:block rv:text-[13px] rv:text-muted">{diagram.caption}</span>}
        </figcaption>
        <button
          type="button"
          onClick={() => setFull(true)}
          aria-label={`Open ${diagram.title} full screen`}
          data-rv-tip="Full screen"
          className="rv:-mt-1 rv:shrink-0 rv:rounded-md rv:p-1.5 rv:text-muted rv:transition-colors rv:hover:bg-sunken rv:hover:text-fg"
        >
          <Maximize2 className="rv:size-4" aria-hidden />
        </button>
      </div>
      {/* Focusable, so a diagram wider than the page can be scrolled with the keyboard. */}
      <div
        role="region"
        aria-label={diagram.title}
        tabIndex={0}
        className={cx(
          FULL_BLEED,
          PAGE_INSET,
          "rv:overflow-x-auto rv:focus-visible:outline-2 rv:focus-visible:outline-accent"
        )}
      >
        <DiagramDrawing diagram={diagram} onOpenGroup={onOpenGroup} />
      </div>
      <DiagramLegend nodes={diagram.kind === "flow-diagram" ? diagram.nodes : diagram.participants} />
      <ZoomDialog open={full} onClose={() => setFull(false)} title={diagram.title} maxFit={2}>
        <DiagramDrawing
          diagram={diagram}
          natural
          onOpenGroup={(groupId) => {
            setFull(false);
            onOpenGroup(groupId);
          }}
        />
      </ZoomDialog>
    </figure>
  );
}

/** Screenshots from the PR and the diagrams of the change; diagram boxes open their groups. */
export function Visuals({ visuals }: { visuals: Visual[] }) {
  const goToGroup = useReview((s) => s.goToGroup);
  const openGroup = (groupId: string) => goToGroup(groupId);
  return (
    <div className="rv:space-y-12">
      {visuals.map((visual) => {
        switch (visual.kind) {
          case "screenshot":
            return <ScreenshotFigure key={visual.id} screenshot={visual} />;
          case "flow-diagram":
          case "sequence-diagram":
            return <DiagramFigure key={visual.id} diagram={visual} onOpenGroup={openGroup} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
