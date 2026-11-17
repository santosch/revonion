import { useEffect, useRef, useState, type ReactNode } from "react";
import { loadSidebarWidth, saveSidebarWidth } from "../model/preferences";
import { AnimatePresence, motion } from "motion/react";
import { StepPage } from "../pages/StepPage";
import { stepKey } from "../model/path";
import { slide } from "../primitives/motion";
import { useReview } from "../state/context";
import { Breadcrumbs } from "./Breadcrumbs";
import { PathNav } from "./PathNav";
import { SidebarHandle } from "./SidebarHandle";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { StepFooter } from "./StepFooter";
import { TopBar } from "./TopBar";

/** Top bar, the layer's pages on the left, breadcrumbs over the current page, and back/next at the bottom. */
export function ReviewLayout({ actions }: { actions?: ReactNode }) {
  const { position, step } = useReview();
  const main = useRef<HTMLElement>(null);
  const [sidebarWidth, setSidebarWidth] = useState(loadSidebarWidth);

  // A new page starts at its top. Focus on the old page (or none) moves to the new one, so the
  // keyboard keeps working when the control that led here leaves with its page.
  useEffect(() => {
    const page = main.current;
    if (!page) return;
    page.scrollTo({ top: 0 });
    const active = document.activeElement;
    if (!active || active === document.body || page.contains(active)) page.focus({ preventScroll: true });
  }, [position.index]);

  return (
    <div className="or:flex or:h-full or:min-h-0 or:flex-col">
      <TopBar actions={actions} />
      <div className="or:flex or:min-h-0 or:flex-1">
        <PathNav width={sidebarWidth} />
        <SidebarHandle width={sidebarWidth} onResize={setSidebarWidth} onDone={saveSidebarWidth} />
        <div className="or:flex or:min-w-0 or:flex-1 or:flex-col">
          <Breadcrumbs />
          <main
            ref={main}
            tabIndex={-1}
            className="or:relative or:min-h-0 or:flex-1 or:overflow-x-hidden or:overflow-y-auto or:outline-none"
          >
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
