import type { Visual } from "@onion-review/schema";
import { ExternalLink, ImageOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { DiagramLegend } from "../diagrams/DiagramLegend";
import { FlowDiagram } from "../diagrams/FlowDiagram";
import { SequenceDiagram } from "../diagrams/SequenceDiagram";
import { useReview } from "../state/context";
import { FULL_BLEED, PAGE_INSET } from "../primitives/layout";
import { cx } from "../util";

type Screenshot = Extract<Visual, { kind: "screenshot" }>;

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
        // An embedded image opens where it came from (browsers don't open data URLs as pages).
        <a href={screenshot.source ?? screenshot.url} target="_blank" rel="noreferrer">
          <img
            src={screenshot.url}
            alt={screenshot.alt}
            loading="lazy"
            onError={() => setFailed(true)}
            className="or:w-full or:rounded-lg or:shadow-[0_0_0_1px_var(--orv-line)]"
          />
        </a>
      )}
      {screenshot.caption && <figcaption className="or:text-[13px] or:text-muted">{screenshot.caption}</figcaption>}
    </figure>
  );
}

/** A diagram across the full width of the content area; its title, caption and legend stay in the column. */
function DiagramFigure({
  title,
  caption,
  legend,
  children,
}: {
  title: string;
  caption?: string | undefined;
  legend: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className="or:space-y-4">
      <figcaption className="or:space-y-0.5">
        <span className="or:block or:font-medium">{title}</span>
        {caption && <span className="or:block or:text-[13px] or:text-muted">{caption}</span>}
      </figcaption>
      {/* Focusable, so a diagram wider than the page can be scrolled with the keyboard. */}
      <div
        role="region"
        aria-label={title}
        tabIndex={0}
        className={cx(
          FULL_BLEED,
          PAGE_INSET,
          "or:overflow-x-auto or:focus-visible:outline-2 or:focus-visible:outline-accent"
        )}
      >
        {children}
      </div>
      {legend}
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
            return (
              <DiagramFigure
                key={visual.id}
                title={visual.title}
                caption={visual.caption}
                legend={<DiagramLegend nodes={visual.nodes} />}
              >
                <FlowDiagram diagram={visual} onOpenGroup={openGroup} />
              </DiagramFigure>
            );
          case "sequence-diagram":
            return (
              <DiagramFigure
                key={visual.id}
                title={visual.title}
                caption={visual.caption}
                legend={<DiagramLegend nodes={visual.participants} />}
              >
                <SequenceDiagram diagram={visual} onOpenGroup={openGroup} />
              </DiagramFigure>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
