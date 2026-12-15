import { ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { stepKey, trail } from "../model/path";
import { PAGE_INSET } from "../primitives/layout";
import { useReview } from "../state/context";
import { cx } from "../util";

/** Where the current page sits: its section, its group, the group's details, and the page itself. */
export function Breadcrumbs() {
  const model = useReview((s) => s.model);
  const path = useReview((s) => s.path);
  const position = useReview((s) => s.position);
  const step = useReview((s) => s.step);
  const go = useReview((s) => s.go);
  const crumbs = trail(model, path, position.index);
  return (
    <nav
      aria-label="Breadcrumbs"
      className={cx("rv:flex rv:h-10 rv:shrink-0 rv:items-center rv:border-b rv:border-line", PAGE_INSET)}
    >
      <motion.ol
        key={stepKey(step)}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.15 }}
        className="rv:flex rv:min-w-0 rv:items-center rv:gap-1.5 rv:text-[12.5px] rv:text-muted"
      >
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li key={crumb.index ?? `section:${crumb.label}`} className="rv:flex rv:min-w-0 rv:items-center rv:gap-1.5">
              {index > 0 && <ChevronRight className="rv:size-3.5 rv:shrink-0 rv:text-subtle" aria-hidden />}
              <span className="rv:min-w-0 rv:truncate">
                {last ? (
                  <span aria-current="page" className="rv:text-fg">
                    {crumb.label}
                  </span>
                ) : crumb.index !== undefined ? (
                  <button
                    type="button"
                    onClick={() => go(crumb.index!)}
                    className="rv:transition-colors rv:hover:text-accent"
                  >
                    {crumb.label}
                  </button>
                ) : (
                  crumb.label
                )}
              </span>
            </li>
          );
        })}
      </motion.ol>
    </nav>
  );
}
