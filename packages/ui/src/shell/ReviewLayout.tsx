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
import { ScrollMarks } from "../primitives/ScrollMarks";
import { Toasts } from "../primitives/Toasts";
import { ReviewSettings } from "../settings/ReviewSettings";
import { CodeNavigation } from "../code/CodeNavigation";
import { StepFooter } from "./StepFooter";
import { TopBar, type Home } from "./TopBar";

/** Top bar, the layer's pages on the left, breadcrumbs over the current page, and back/next at the bottom. */
export function ReviewLayout({ actions, home }: { actions?: ReactNode; home?: Home | undefined }) {
  const position = useReview((s) => s.position);
  const step = useReview((s) => s.step);
  const target = useReview((s) => s.target);
  const clearTarget = useReview((s) => s.clearTarget);
  const main = useRef<HTMLElement>(null);
  const [sidebarWidth, setSidebarWidth] = useState(loadSidebarWidth);

  // A new page starts at its top and has the focus, so the arrow keys scroll it (the browser's own
  // scrolling), whatever led here: a key, the sidebar, the breadcrumbs or the bottom bar. Only a
  // field outside the page being typed in, or an open dialog, keeps the focus where it is (a field
  // on the old page leaves with it). When the review first shows, it takes the focus only if
  // nothing else has it: in a host's page, the host's controls keep theirs.
  const shown = useRef(false);
  useEffect(() => {
    const page = main.current;
    if (!page) return;
    page.scrollTo({ top: 0 });
    const active = document.activeElement;
    const first = !shown.current;
    shown.current = true;
    if (first && active && active !== document.body && !page.closest(".rv-root")?.contains(active)) return;
    const typing = active instanceof HTMLElement && active.matches("input, textarea, select, [contenteditable]");
    const stay = Boolean(active?.closest("dialog[open]")) || (typing && !page.contains(active));
    if (!stay) page.focus({ preventScroll: true });
  }, [position.index]);

  // A page reached to show something (a comment, from the submit page) scrolls it into view once
  // it's there: its code renders a moment after the page.
  useEffect(() => {
    if (!target) return;
    let tries = 0;
    const timer = setInterval(() => {
      const element = target.id ? main.current?.querySelector(`[data-rv-id="${CSS.escape(target.id)}"]`) : null;
      if (element || !target.id || ++tries > 30) {
        clearInterval(timer);
        element?.scrollIntoView({ block: "center" });
        clearTarget();
      }
    }, 100);
    return () => clearInterval(timer);
  }, [target, clearTarget]);

  return (
    <CodeNavigation>
      <div className="rv:flex rv:h-full rv:min-h-0 rv:flex-col">
        <TopBar actions={actions} home={home} />
        <div className="rv:flex rv:min-h-0 rv:flex-1">
          <PathNav width={sidebarWidth} />
          <SidebarHandle width={sidebarWidth} onResize={setSidebarWidth} onDone={saveSidebarWidth} />
          <div className="rv:flex rv:min-w-0 rv:flex-1 rv:flex-col">
            <Breadcrumbs />
            {/* The page, and next to its scrollbar where on it the warnings and comments are. */}
            <div className="rv:relative rv:flex rv:min-h-0 rv:flex-1">
              <main
                ref={main}
                tabIndex={-1}
                className="rv:relative rv:min-h-0 rv:min-w-0 rv:flex-1 rv:[scrollbar-gutter:stable] rv:overflow-x-hidden rv:overflow-y-auto rv:outline-none"
              >
                <AnimatePresence mode="popLayout" initial={false} custom={position.direction}>
                  <motion.div
                    key={stepKey(step)}
                    className="rv:@container"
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
              <ScrollMarks page={main} />
            </div>
          </div>
        </div>
        <StepFooter />
        <ReviewSettings />
        <Toasts />
      </div>
    </CodeNavigation>
  );
}
