import { ChevronRight } from "lucide-react";
import { motion } from "motion/react";
import { stepKey, trail } from "../model/path";
import { PAGE_INSET } from "../primitives/layout";
import { useReview } from "../state/context";
import { cx } from "../util";

/** Where the current page sits: its section, its group, the group's details, and the page itself. */
export function Breadcrumbs() {
  const { model, path, position, step, go } = useReview();
  const crumbs = trail(model, path, position.index);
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
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li key={crumb.index ?? `section:${crumb.label}`} className="or:flex or:min-w-0 or:items-center or:gap-1.5">
              {index > 0 && <ChevronRight className="or:size-3.5 or:shrink-0 or:text-subtle" aria-hidden />}
              <span className="or:min-w-0 or:truncate">
                {last ? (
                  <span aria-current="page" className="or:text-fg">
                    {crumb.label}
                  </span>
                ) : crumb.index !== undefined ? (
                  <button
                    type="button"
                    onClick={() => go(crumb.index!)}
                    className="or:transition-colors or:hover:text-accent"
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
