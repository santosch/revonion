import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { StepPage } from "../pages/StepPage";
import { stepKey } from "../model/path";
import { slide } from "../primitives/motion";
import { useReview } from "../state/context";
import { Breadcrumbs } from "./Breadcrumbs";
import { PathNav } from "./PathNav";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { StepFooter } from "./StepFooter";
import { TopBar } from "./TopBar";

/** Top bar, the layer's pages on the left, breadcrumbs over the current page, and back/next at the bottom. */
export function ReviewLayout({ actions }: { actions?: ReactNode }) {
  const { position, step } = useReview();
  const main = useRef<HTMLElement>(null);

  // A new page starts at its top.
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
  }, [position.index]);

  return (
    <div className="or:flex or:h-full or:min-h-0 or:flex-col">
      <TopBar actions={actions} />
      <div className="or:flex or:min-h-0 or:flex-1">
        <PathNav />
        <div className="or:flex or:min-w-0 or:flex-1 or:flex-col">
          <Breadcrumbs />
          <main ref={main} className="or:relative or:min-h-0 or:flex-1 or:overflow-y-auto or:overflow-x-hidden">
            <AnimatePresence mode="popLayout" initial={false} custom={position.direction}>
              <motion.div
                key={stepKey(step)}
                className="or:@container"
                custom={position.direction}
                variants={slide}
                initial="enter"
                animate="center"
                exit="exit"
              >
                <StepPage />
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
      <StepFooter />
      <ShortcutsDialog />
    </div>
  );
}
