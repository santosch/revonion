import type { LayerId, ReviewAnswers, ReviewBundle } from "@onion-review/schema";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  answersMatchBundle,
  emptyAnswers,
  findAnswer,
  layerStatus,
  setAnswer,
  setLayerStatus,
  visitGroup,
} from "../model/answers";
import { buildPath, decisionsOn, layerOf, stepForGroup, stepForLayer, stepForQuestion, stepKey } from "../model/path";
import { loadDiffMode, loadPosition, saveDiffMode, savePosition, type DiffMode } from "../model/preferences";
import { buildModel } from "../model/review-model";
import type { ShortcutAction } from "../model/shortcuts";
import { answersStorageKey, memoryAnswerStore, type AnswerStore } from "../model/stores";
import { ReviewContext, type Position, type ReviewContextValue } from "./context";
import { useShortcuts } from "./useShortcuts";

const LAYER_ORDER: (LayerId | "summary")[] = ["big-picture", "architecture", "details", "summary"];

export interface ReviewProviderProps {
  bundle: ReviewBundle;
  answerStore?: AnswerStore | undefined;
  /** Shortcuts on the whole page, or only while focus is inside the review. */
  shortcuts: "global" | "within";
  /** The element shortcuts and focus actions are scoped to. */
  root: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/** Holds a review's state (answers, position, preferences) and the actions on it. */
export function ReviewProvider({ bundle, answerStore, shortcuts, root, children }: ReviewProviderProps) {
  const model = useMemo(() => buildModel(bundle), [bundle]);
  const path = useMemo(() => buildPath(model), [model]);
  const store = useMemo(() => answerStore ?? memoryAnswerStore(), [answerStore]);
  const reviewKey = answersStorageKey(bundle);

  const [answers, setAnswers] = useState<ReviewAnswers>(() => emptyAnswers(bundle));
  const [position, setPosition] = useState<Position>(() => {
    const saved = loadPosition(reviewKey);
    const index = saved ? path.findIndex((step) => stepKey(step) === saved.step) : -1;
    return index >= 0 ? { index, card: saved!.card, direction: 1 } : { index: 0, card: 0, direction: 1 };
  });
  const [diffMode, setDiffModeState] = useState<DiffMode>(loadDiffMode);
  const [helpOpen, setHelpOpen] = useState(false);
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

  const step = path[Math.min(position.index, path.length - 1)]!;
  const decisions = decisionsOn(model, step);
  const card = Math.min(position.card, Math.max(0, decisions.length - 1));

  useEffect(() => {
    savePosition(reviewKey, { step: stepKey(step), card });
  }, [reviewKey, step, card]);

  const update = (change: (current: ReviewAnswers) => ReviewAnswers) => {
    changed.current = true;
    setAnswers(change);
  };

  const go = (index: number, nextCard = 0) => {
    if (index < 0 || index >= path.length) return;
    const forward = index > position.index || (index === position.index && nextCard >= position.card);
    setPosition({ index, card: nextCard, direction: forward ? 1 : -1 });
  };

  const goToLayer = (layer: LayerId | "summary") =>
    go(layer === "summary" ? path.length - 1 : stepForLayer(path, layer));

  const value: ReviewContextValue = {
    model,
    answers,
    path,
    position: { index: position.index, card, direction: position.direction },
    step,
    decisions,
    currentDecision: decisions[card],

    go,
    next: () => {
      if (card < decisions.length - 1) return go(position.index, card + 1);
      if (step.kind === "checkpoint" && layerStatus(answers, step.layer)?.state !== "stopped") {
        update((a) => setLayerStatus(a, step.layer, "done", new Date()));
      }
      go(position.index + 1);
    },
    previous: () => {
      if (card > 0) return go(position.index, card - 1);
      const before = path[position.index - 1];
      if (before) go(position.index - 1, Math.max(0, decisionsOn(model, before).length - 1));
    },
    // Not every group has a page in layer 2 (nothing structural to see); its details page always exists.
    goToGroup: (groupId, layer) => {
      const index = stepForGroup(path, groupId, layer);
      go(index >= 0 ? index : stepForGroup(path, groupId, "details"));
    },
    goToQuestion: (questionId) => {
      const question = model.questionById.get(questionId);
      if (!question) return;
      const index = stepForQuestion(path, question);
      const target = path[index];
      go(
        index,
        target
          ? Math.max(
              0,
              decisionsOn(model, target).findIndex((q) => q.id === questionId)
            )
          : 0
      );
    },
    goToLayer,

    answer: (questionId, patch) => update((a) => setAnswer(a, questionId, patch, new Date())),
    visit: (groupId, state) => update((a) => visitGroup(a, groupId, state, new Date())),
    setLayer: (layer, state, note) => update((a) => setLayerStatus(a, layer, state, new Date(), note)),

    diffMode,
    setDiffMode: (mode) => {
      setDiffModeState(mode);
      saveDiffMode(mode);
    },
    helpOpen,
    setHelpOpen,
  };

  const onShortcut = (action: ShortcutAction) => {
    if (helpOpen) {
      if (action.type === "help") setHelpOpen(false);
      return;
    }
    const decision = value.currentDecision;
    switch (action.type) {
      case "next":
        return value.next();
      case "previous":
        return value.previous();
      case "choose": {
        const option = decision?.options[action.option];
        if (!decision || !option) return;
        const selected = findAnswer(answers, decision.id)?.optionId === option.id;
        return value.answer(decision.id, { optionId: selected ? undefined : option.id });
      }
      case "comment":
        return root.current?.querySelector<HTMLTextAreaElement>("[data-current-decision] textarea")?.focus();
      case "leave-field":
        return (document.activeElement as HTMLElement | null)?.blur();
      case "reviewed":
      case "skimmed":
        if (step.kind !== "group") return;
        value.visit(step.groupId, action.type);
        return go(position.index + 1);
      case "toggle-diff":
        return value.setDiffMode(diffMode === "split" ? "unified" : "split");
      case "previous-layer":
      case "next-layer": {
        const current = LAYER_ORDER.indexOf(layerOf(step) ?? "summary");
        const target = LAYER_ORDER[current + (action.type === "next-layer" ? 1 : -1)];
        if (target) goToLayer(target);
        return;
      }
      case "help":
        return setHelpOpen(true);
    }
  };

  useShortcuts(root, shortcuts, onShortcut);

  return <ReviewContext value={value}>{children}</ReviewContext>;
}
