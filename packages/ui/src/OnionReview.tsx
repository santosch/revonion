import type { LayerId, ReviewAnswers, ReviewBundle } from "@onion-review/schema";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArchitectureLayer, BigPictureLayer, DetailsLayer } from "./components/Layers";
import { Sidebar } from "./components/Sidebar";
import { SummaryView } from "./components/Summary";
import { ReviewContext, type ReviewContextValue, type View } from "./context";
import { answersMatchBundle, emptyAnswers, setAnswer, setLayerStatus, visitGroup } from "./model/answers";
import { buildModel } from "./model/review-model";
import { memoryAnswerStore, type AnswerStore } from "./model/stores";
import { cx } from "./util";

export interface OnionReviewProps {
  /** A parsed bundle (see `parseBundle` in @onion-review/schema). Remount with a new `key` to switch bundles. */
  bundle: ReviewBundle;
  /** Where answers are loaded from and saved to. Defaults to memory only. */
  answerStore?: AnswerStore;
  /** "system" follows the OS preference. */
  theme?: "light" | "dark" | "system";
  className?: string;
}

/**
 * The review experience for one bundle: the three onion layers, each explained first, then its
 * questions; groups to skim or review; and a summary. Fills its container; give it a height.
 */
export function OnionReview({ bundle, answerStore, theme = "system", className }: OnionReviewProps) {
  const model = useMemo(() => buildModel(bundle), [bundle]);
  const store = useMemo(() => answerStore ?? memoryAnswerStore(), [answerStore]);
  const [answers, setAnswers] = useState<ReviewAnswers>(() => emptyAnswers(bundle));
  const [view, setView] = useState<View>("big-picture");
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(
    () => new Set(model.groups.filter((g) => g.triage.level === "needs-you").map((g) => g.id))
  );
  // What to scroll to after the next render: a CSS selector within the review.
  const [focus, setFocus] = useState<{ selector: string; at: number } | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  // Set once the reviewer changed something; from then on, a late load must not overwrite it.
  const changed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void store.load().then((loaded) => {
      if (!cancelled && !changed.current && loaded && answersMatchBundle(loaded, bundle)) setAnswers(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [store, bundle]);

  useEffect(() => {
    if (changed.current) void store.save(answers);
  }, [store, answers]);

  // Bring a group or question into view after navigating to it.
  useEffect(() => {
    if (!focus) return;
    mainRef.current?.querySelector(focus.selector)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focus, view]);

  const update = (change: (current: ReviewAnswers) => ReviewAnswers) => {
    changed.current = true;
    setAnswers(change);
  };

  const context: ReviewContextValue = {
    model,
    answers,
    view,
    goTo: (next) => {
      setView(next);
      setFocus(null);
      mainRef.current?.scrollTo({ top: 0 });
    },
    answer: (questionId, patch) => update((a) => setAnswer(a, questionId, patch, new Date())),
    visit: (groupId, state) => update((a) => visitGroup(a, groupId, state, new Date())),
    setLayer: (layer: LayerId, state, note) => update((a) => setLayerStatus(a, layer, state, new Date(), note)),
    openGroup: (groupId, layer) => {
      setView(layer ?? (view === "architecture" ? "architecture" : "details"));
      setOpenGroups((open) => new Set(open).add(groupId));
      setFocus({ selector: `[data-group-id="${CSS.escape(groupId)}"]`, at: Date.now() });
    },
    openQuestion: (questionId) => {
      const question = model.questionById.get(questionId);
      if (!question) return;
      setView(question.layer);
      const { groupId } = question;
      if (groupId) setOpenGroups((open) => new Set(open).add(groupId));
      setFocus({ selector: `[data-question-id="${CSS.escape(questionId)}"]`, at: Date.now() });
    },
    isGroupOpen: (groupId) => openGroups.has(groupId),
    toggleGroup: (groupId) =>
      setOpenGroups((open) => {
        const next = new Set(open);
        if (!next.delete(groupId)) next.add(groupId);
        return next;
      }),
  };

  return (
    <ReviewContext value={context}>
      <div
        data-theme={theme}
        className={cx("or-root or:flex or:h-full or:min-h-0 or:w-full or:flex-col or:md:flex-row", className)}
      >
        <Sidebar />
        <main ref={mainRef} className="or:min-h-0 or:min-w-0 or:flex-1 or:overflow-y-auto">
          {view === "big-picture" && <BigPictureLayer />}
          {view === "architecture" && <ArchitectureLayer />}
          {view === "details" && <DetailsLayer />}
          {view === "summary" && <SummaryView />}
        </main>
      </div>
    </ReviewContext>
  );
}
