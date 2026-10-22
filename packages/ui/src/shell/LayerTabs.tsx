import { Check } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { layerStatus } from "../model/answers";
import { layerOf } from "../model/path";
import { LAYER_INFO, LAYERS } from "../model/review-model";
import { useReview } from "../state/context";
import { cx } from "../util";

// The review as a flow of arrow-shaped steps across the full height of the top bar: the three
// layers, then submitting. Each step is notched on the left and pointed on the right, overlapping
// the one before by the arrow's depth; hairlines trace the arrows. The fill shows where you are,
// like a progress bar: the current step blue, the steps before it lightly filled. The badge shows
// what's finished: a green check for a done layer, red for a stopped one.

/** How far an arrow's point reaches, in pixels. */
const DEPTH = 14;

const ARROW: CSSProperties = {
  clipPath: `polygon(0 0, calc(100% - ${DEPTH}px) 0, 100% 50%, calc(100% - ${DEPTH}px) 100%, 0 100%, ${DEPTH}px 50%)`,
  marginLeft: -DEPTH,
  paddingLeft: DEPTH + 14,
  paddingRight: DEPTH + 10,
};

/** Where a step lies relative to the current one. */
type Place = "passed" | "current" | "ahead";

/** What a layer's checkpoint says; "open" until it's passed or stopped. */
type Status = "done" | "stopped" | "open";

const FILL: Record<Place, string> = {
  passed: "or:bg-passed or:text-fg",
  current: "or:bg-accent-soft or:text-accent",
  ahead: "or:text-muted or:hover:bg-sunken or:hover:text-fg or:transition-colors",
};

const BADGE: Record<Status, string> = {
  done: "or:bg-approve or:text-on-accent",
  stopped: "or:bg-needs or:text-on-accent",
  open: "or:bg-sunken or:text-muted",
};

/** A hairline along an arrow's edge, from top to bottom. */
function Edge({ side }: { side: "left" | "right" }) {
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${DEPTH} 100`}
      preserveAspectRatio="none"
      className={cx(
        "or:pointer-events-none or:absolute or:inset-y-0 or:z-10 or:h-full or:text-line-strong",
        side === "right" ? "or:right-0" : "or:left-0"
      )}
      style={{ width: DEPTH, ...(side === "left" && { marginLeft: -DEPTH }) }}
    >
      <polyline
        points={`0,0 ${DEPTH},50 0,100`}
        fill="none"
        stroke="currentColor"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function FlowStep({
  label,
  badge,
  place,
  status,
  first,
  onClick,
}: {
  label: string;
  badge: ReactNode;
  place: Place;
  status: Status;
  first: boolean;
  onClick: () => void;
}) {
  return (
    <div className="or:relative or:flex">
      {first && <Edge side="left" />}
      <button
        type="button"
        onClick={onClick}
        aria-current={place === "current" ? "step" : undefined}
        style={ARROW}
        className={cx(
          "or:flex or:h-full or:items-center or:gap-2 or:text-[13px] or:font-medium or:whitespace-nowrap or:transition-colors or:duration-200",
          FILL[place]
        )}
      >
        <span
          className={cx(
            "or:flex or:size-5 or:items-center or:justify-center or:rounded-full or:text-[11px] or:font-semibold or:transition-colors or:duration-200",
            status === "open" && place === "current" ? "or:bg-accent or:text-on-accent" : BADGE[status]
          )}
        >
          {badge}
        </span>
        {label}
        {status !== "open" && <span className="or:sr-only">({status === "done" ? "done" : "stopped"})</span>}
      </button>
      <Edge side="right" />
    </div>
  );
}

/** The three layers and submitting, as a flow: where you are in the onion, and what's done. */
export function LayerTabs() {
  const { answers, step, goToLayer } = useReview();
  const current = layerOf(step) ?? "summary";
  const currentIndex = current === "summary" ? LAYERS.length : LAYERS.indexOf(current);
  const placeOf = (index: number): Place =>
    index < currentIndex ? "passed" : index === currentIndex ? "current" : "ahead";
  return (
    <nav aria-label="Layers" className="or:flex or:self-stretch" style={{ paddingLeft: DEPTH }}>
      {LAYERS.map((layer, index) => {
        const info = LAYER_INFO[layer];
        const status = layerStatus(answers, layer)?.state;
        return (
          <FlowStep
            key={layer}
            label={info.title}
            badge={status === "done" ? <Check className="or:size-3" aria-hidden /> : info.number}
            place={placeOf(index)}
            status={status ?? "open"}
            first={index === 0}
            onClick={() => goToLayer(layer)}
          />
        );
      })}
      <FlowStep
        label="Submit"
        badge={LAYERS.length + 1}
        place={placeOf(LAYERS.length)}
        status="open"
        first={false}
        onClick={() => goToLayer("summary")}
      />
    </nav>
  );
}
