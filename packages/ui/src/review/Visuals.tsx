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
    <figure className="or:space-y-2">
      {failed ? (
        // An image that isn't embedded, from a private repository, only loads when signed in to GitHub.
        <a
          href={screenshot.source ?? screenshot.url}
          target="_blank"
          rel="noreferrer"
          className="or:flex or:h-40 or:flex-col or:items-center or:justify-center or:gap-2 or:rounded-lg or:border or:border-dashed or:border-line-strong or:text-muted or:transition-colors or:hover:text-accent"
        >
          <ImageOff className="or:size-5" aria-hidden />
          <span className="or:inline-flex or:items-center or:gap-1 or:text-xs">
            Couldn't load the image. Open it on GitHub <ExternalLink className="or:size-3" aria-hidden />
          </span>
        </a>
      ) : (
        <ZoomableImage
          src={screenshot.url}
          alt={screenshot.alt}
          source={screenshot.source}
          onError={() => setFailed(true)}
          className="or:w-full or:rounded-lg or:shadow-[0_0_0_1px_var(--orv-line)]"
        />
      )}
      {screenshot.caption && <figcaption className="or:text-[13px] or:text-muted">{screenshot.caption}</figcaption>}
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
    <figure className="or:space-y-4">
      <div className="or:flex or:items-start or:justify-between or:gap-4">
        <figcaption className="or:space-y-0.5">
          <span className="or:block or:font-medium">{diagram.title}</span>
          {diagram.caption && <span className="or:block or:text-[13px] or:text-muted">{diagram.caption}</span>}
        </figcaption>
        <button
          type="button"
          onClick={() => setFull(true)}
          aria-label={`Open ${diagram.title} full screen`}
          title="Full screen"
          className="or:-mt-1 or:shrink-0 or:rounded-md or:p-1.5 or:text-muted or:transition-colors or:hover:bg-sunken or:hover:text-fg"
        >
          <Maximize2 className="or:size-4" aria-hidden />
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
          "or:overflow-x-auto or:focus-visible:outline-2 or:focus-visible:outline-accent"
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
  const { goToGroup } = useReview();
  const openGroup = (groupId: string) => goToGroup(groupId, "architecture");
  return (
    <div className="or:space-y-12">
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
