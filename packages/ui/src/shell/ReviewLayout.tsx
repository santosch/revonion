import { useEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { StepPage } from "../pages/StepPage";
import { stepKey } from "../model/path";
import { slide } from "../primitives/motion";
import { useReview } from "../state/context";
import { PathNav } from "./PathNav";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { StepFooter } from "./StepFooter";
import { TopBar } from "./TopBar";

/** Top bar, the layer's pages on the left, the current page, and back/next at the bottom. */
export function ReviewLayout({ actions }: { actions?: ReactNode }) {
  const { position, step } = useReview();
  const main = useRef<HTMLElement>(null);

  // A new page starts at its top.
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
  }, [position.index]);

  // A new decision on the same page comes into view.
  useEffect(() => {
    main.current?.querySelector("[aria-label=Decisions]")?.scrollIntoView({ block: "start" });
  }, [position.card]);

  return (
    <div className="or:flex or:h-full or:min-h-0 or:flex-col">
      <TopBar actions={actions} />
      <div className="or:flex or:min-h-0 or:flex-1">
        <PathNav />
        <main ref={main} className="or:min-w-0 or:flex-1 or:overflow-y-auto">
          <AnimatePresence mode="wait" initial={false} custom={position.direction}>
            <motion.div
              key={stepKey(step)}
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
      <StepFooter />
      <ShortcutsDialog />
    </div>
  );
}
