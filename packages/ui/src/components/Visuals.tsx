import type { Visual } from "@onion-review/schema";
import { ExternalLink, ImageOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { DiagramLegend, FlowDiagramView, SequenceDiagramView } from "./Diagrams";

type Screenshot = Extract<Visual, { kind: "screenshot" }>;

function ScreenshotView({ screenshot }: { screenshot: Screenshot }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="or:space-y-1.5">
      {failed ? (
        // Images from private repos only load when the viewer is signed in to GitHub.
        <a
          href={screenshot.url}
          target="_blank"
          rel="noreferrer"
          className="or:flex or:h-40 or:flex-col or:items-center or:justify-center or:gap-2 or:rounded-md or:border or:border-dashed or:border-line or:text-muted or:hover:text-accent"
        >
          <ImageOff className="or:size-5" aria-hidden />
          <span className="or:inline-flex or:items-center or:gap-1 or:text-xs">
            Couldn't load the image. Open it on GitHub <ExternalLink className="or:size-3" aria-hidden />
          </span>
        </a>
      ) : (
        <a href={screenshot.url} target="_blank" rel="noreferrer">
          <img
            src={screenshot.url}
            alt={screenshot.alt}
            loading="lazy"
            onError={() => setFailed(true)}
            className="or:w-full or:rounded-md or:border or:border-line or:bg-surface"
          />
        </a>
      )}
      {screenshot.caption && <figcaption className="or:text-xs or:text-muted">{screenshot.caption}</figcaption>}
    </figure>
  );
}

function DiagramCard({
  title,
  caption,
  children,
}: {
  title: string;
  caption?: string | undefined;
  children: ReactNode;
}) {
  return (
    <figure className="or:space-y-2 or:rounded-lg or:border or:border-line or:bg-surface or:p-4">
      <figcaption>
        <span className="or:font-medium">{title}</span>
        {caption && <span className="or:ml-2 or:text-xs or:text-muted">{caption}</span>}
      </figcaption>
      <div className="or:space-y-3 or:overflow-x-auto">{children}</div>
    </figure>
  );
}

export function Visuals({ visuals }: { visuals: Visual[] }) {
  const screenshots = visuals.filter((v): v is Screenshot => v.kind === "screenshot");
  return (
    <div className="or:space-y-4">
      {screenshots.length > 0 && (
        <div className="or:grid or:gap-4 or:sm:grid-cols-2">
          {screenshots.map((s) => (
            <ScreenshotView key={s.id} screenshot={s} />
          ))}
        </div>
      )}
      {visuals.map((visual) =>
        visual.kind === "flow-diagram" ? (
          <DiagramCard key={visual.id} title={visual.title} caption={visual.caption}>
            <FlowDiagramView diagram={visual} />
            <DiagramLegend nodes={visual.nodes} />
          </DiagramCard>
        ) : visual.kind === "sequence-diagram" ? (
          <DiagramCard key={visual.id} title={visual.title} caption={visual.caption}>
            <SequenceDiagramView diagram={visual} />
            <DiagramLegend nodes={visual.participants} />
          </DiagramCard>
        ) : null
      )}
    </div>
  );
}
