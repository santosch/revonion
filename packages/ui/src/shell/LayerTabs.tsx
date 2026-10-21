import { Check } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import { useId } from "react";
import { GLIDE } from "../primitives/motion";
import { layerStatus } from "../model/answers";
import { layerOf } from "../model/path";
import { LAYER_INFO, LAYERS } from "../model/review-model";
import { useReview } from "../state/context";
import { cx } from "../util";

/** The three layers and the summary, as tabs: where you are in the onion. */
export function LayerTabs() {
  const { answers, step, goToLayer } = useReview();
  const current = layerOf(step) ?? "summary";
  const id = useId();
  const tab = (active: boolean) =>
    cx(
      "or:relative or:flex or:h-12 or:items-center or:gap-2 or:px-3 or:text-[13px] or:font-medium or:whitespace-nowrap or:transition-colors",
      active ? "or:text-fg" : "or:text-muted or:hover:text-fg"
    );
  return (
    <LayoutGroup id={id}>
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
                    ? "or:bg-approve-soft or:text-approve-text"
                    : status === "stopped"
                      ? "or:bg-needs-soft or:text-needs-text"
                      : "or:bg-sunken"
                )}
              >
                {status === "done" ? <Check className="or:size-3" aria-label="done" /> : info.number}
              </span>
              {info.title}
              {current === layer && <Underline />}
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
          {current === "summary" && <Underline />}
        </button>
      </nav>
    </LayoutGroup>
  );
}

/** The active tab's underline; it glides from tab to tab. */
function Underline() {
  return (
    <motion.span
      layoutId="layer-tab"
      transition={GLIDE}
      className="or:absolute or:inset-x-2 or:bottom-0 or:h-0.5 or:rounded-full or:bg-accent"
    />
  );
}
