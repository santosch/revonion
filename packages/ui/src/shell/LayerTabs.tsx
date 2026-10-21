import { Check } from "lucide-react";
import { layerStatus } from "../model/answers";
import { layerOf } from "../model/path";
import { LAYER_INFO, LAYERS } from "../model/review-model";
import { useReview } from "../state/context";
import { cx } from "../util";

/** The three layers and the summary, as tabs: where you are in the onion. */
export function LayerTabs() {
  const { answers, step, goToLayer } = useReview();
  const current = layerOf(step) ?? "summary";
  const tab = (active: boolean) =>
    cx(
      "or:flex or:h-12 or:items-center or:gap-2 or:border-b-2 or:px-3 or:text-[13px] or:whitespace-nowrap or:transition-colors",
      active ? "or:border-accent or:font-medium or:text-fg" : "or:border-transparent or:text-muted or:hover:text-fg"
    );
  return (
    <nav aria-label="Layers" className="or:flex or:items-stretch">
      {LAYERS.map((layer) => {
        const info = LAYER_INFO[layer];
        const status = layerStatus(answers, layer)?.state;
        return (
          <button
            key={layer}
            type="button"
            onClick={() => goToLayer(layer)}
            aria-current={current === layer ? "page" : undefined}
            className={tab(current === layer)}
          >
            <span
              className={cx(
                "or:flex or:size-[18px] or:items-center or:justify-center or:rounded-full or:text-[11px] or:font-semibold",
                status === "done"
                  ? "or:bg-harmless-soft or:text-harmless"
                  : status === "stopped"
                    ? "or:bg-needs-soft or:text-needs"
                    : "or:bg-sunken"
              )}
            >
              {status === "done" ? <Check className="or:size-3" aria-label="done" /> : info.number}
            </span>
            {info.title}
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => goToLayer("summary")}
        aria-current={current === "summary" ? "page" : undefined}
        className={tab(current === "summary")}
      >
        Summary
      </button>
    </nav>
  );
}
