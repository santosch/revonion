import { useEffect, useRef, type ReactNode } from "react";
import { StepPage } from "../pages/StepPage";
import { useReview } from "../state/context";
import { PathNav } from "./PathNav";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { StepFooter } from "./StepFooter";
import { TopBar } from "./TopBar";

/** Top bar, the layer's pages on the left, the current page, and back/next at the bottom. */
export function ReviewLayout({ actions }: { actions?: ReactNode }) {
  const { position } = useReview();
  const main = useRef<HTMLElement>(null);

  // A new page starts at its top.
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
  }, [position.index]);

  // A new decision on the same page comes into view.
  useEffect(() => {
    main.current?.querySelector("[data-current-decision]")?.scrollIntoView({ block: "nearest" });
  }, [position.card]);

  return (
    <div className="or:flex or:h-full or:min-h-0 or:flex-col">
      <TopBar actions={actions} />
      <div className="or:flex or:min-h-0 or:flex-1">
        <PathNav />
        <main ref={main} className="or:min-w-0 or:flex-1 or:overflow-y-auto">
          <StepPage />
        </main>
      </div>
      <StepFooter />
      <ShortcutsDialog />
    </div>
  );
}
