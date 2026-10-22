import { ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { layerOf, stepKey, stepLabel, stepPosition } from "../model/path";
import { LAYER_INFO } from "../model/review-model";
import { PAGE_INSET } from "../primitives/layout";
import { useReview } from "../state/context";
import { cx } from "../util";

interface Crumb {
  /** Which level of the path it names. */
  level: "layer" | "group" | "page";
  label: string;
  go?: () => void;
}

/** Where the current page sits: its layer, its group, and its place among its siblings. */
export function Breadcrumbs() {
  const { model, path, step, goToLayer, goToGroup } = useReview();
  const layer = layerOf(step);
  const crumbs: Crumb[] = [];
  if (layer) crumbs.push({ level: "layer", label: LAYER_INFO[layer].title, go: () => goToLayer(layer) });
  if (step.kind === "decision" && step.groupId && step.layer !== "big-picture") {
    const group = model.groupById.get(step.groupId);
    const groupLayer = step.layer;
    if (group) crumbs.push({ level: "group", label: group.title, go: () => goToGroup(group.id, groupLayer) });
  }
  const position = stepPosition(path, step);
  crumbs.push({
    level: "page",
    label: position
      ? `${step.kind === "group" ? "Group" : "Decision"} ${position.number} of ${position.total}`
      : stepLabel(model, step),
  });

  return (
    <nav
      aria-label="Breadcrumbs"
      className={cx("or:flex or:h-10 or:shrink-0 or:items-center or:border-b or:border-line", PAGE_INSET)}
    >
      <motion.ol
        key={stepKey(step)}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.15 }}
        className="or:flex or:min-w-0 or:items-center or:gap-1.5 or:text-[12.5px] or:text-muted"
      >
        {crumbs.map((crumb, index) => (
          <li key={crumb.level} className="or:flex or:min-w-0 or:items-center or:gap-1.5">
            {index > 0 && <ChevronRight className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />}
            <span className="or:min-w-0 or:truncate">
              {crumb.go ? (
                <button type="button" onClick={crumb.go} className="or:transition-colors or:hover:text-accent">
                  {crumb.label}
                </button>
              ) : (
                <span aria-current="page" className="or:text-fg">
                  {crumb.label}
                </span>
              )}
            </span>
          </li>
        ))}
      </motion.ol>
    </nav>
  );
}
