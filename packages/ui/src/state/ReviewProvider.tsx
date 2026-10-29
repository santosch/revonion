import type { LayerId, ReviewAnswers, ReviewBundle } from "@onion-review/schema";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  answersMatchBundle,
  emptyAnswers,
  findAnswer,
  layerStatus,
  putLineComment,
  removeLineComment,
  setAnswer,
  setLayerStatus,
  visitGroup,
} from "../model/answers";
import {
  buildPath,
  decisionOn,
  groupOf,
  layerOf,
  stepForGroup,
  stepForLayer,
  stepForQuestion,
  stepKey,
} from "../model/path";
import { loadDiffMode, loadPosition, saveDiffMode, savePosition, type DiffMode } from "../model/preferences";
import { newCommentId } from "../model/line-comments";
import { buildModel } from "../model/review-model";
import type { ShortcutAction } from "../model/shortcuts";
import { answersStorageKey, memoryAnswerStore, type AnswerStore } from "../model/stores";
import { seenState, viewedChanges, type ViewedSync } from "../model/viewed";
import { CodeCommentsContext, type CodeComments } from "../code/comments";
import { ReviewContext, type Position, type ReviewContextValue, type SyncStatus } from "./context";
import { useShortcuts } from "./useShortcuts";

const LAYER_ORDER: (LayerId | "summary")[] = ["big-picture", "architecture", "details", "summary"];

export interface ReviewProviderProps {
  bundle: ReviewBundle;
  answerStore?: AnswerStore | undefined;
  /** Viewed files on GitHub, if the host can reach them. */
  viewedSync?: ViewedSync | undefined;
  /** Shortcuts on the whole page, or only while focus is inside the review. */
  shortcuts: "global" | "within";
  /** The element shortcuts and focus actions are scoped to. */
  root: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/** Holds a review's state (answers, position, preferences) and the actions on it. */
/** How often viewed files are read from GitHub while the review is open (and on returning to it). */
const VIEWED_REFRESH_MS = 60_000;

export function ReviewProvider({ bundle, answerStore, viewedSync, shortcuts, root, children }: ReviewProviderProps) {
  const model = useMemo(() => buildModel(bundle), [bundle]);
  const path = useMemo(() => buildPath(model), [model]);
  const store = useMemo(() => answerStore ?? memoryAnswerStore(), [answerStore]);
  const reviewKey = answersStorageKey(bundle);

  const [answers, setAnswers] = useState<ReviewAnswers>(() => emptyAnswers(bundle));
  const [position, setPosition] = useState<Position>(() => {
    const saved = loadPosition(reviewKey);
    const index = saved ? path.findIndex((step) => stepKey(step) === saved) : -1;
    return { index: Math.max(0, index), direction: 1 };
  });
  const [diffMode, setDiffModeState] = useState<DiffMode>(loadDiffMode);
  const [helpOpen, setHelpOpen] = useState(false);
  // Saved answers load once. Changes made before they arrive are replayed on top of them; nothing
  // is saved until the load settled, and never over answers that failed to load.
  const load = useRef<"pending" | "done" | "failed">("pending");
  const early = useRef<((answers: ReviewAnswers) => ReviewAnswers)[]>([]);
  const changed = useRef(false);
  const saving = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    store.load().then(
      (loaded) => {
        if (cancelled) return;
        load.current = "done";
        if (loaded && answersMatchBundle(loaded, bundle)) {
          setAnswers(early.current.reduce((doc, change) => change(doc), loaded));
        } else if (early.current.length > 0) {
          setAnswers((doc) => ({ ...doc })); // nothing to load: save what's there
        }
        early.current = [];
      },
      (error: unknown) => {
        if (cancelled) return;
        load.current = "failed";
        console.error("onion-review: couldn't load the saved answers; changes won't be saved over them", error);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [store, bundle]);

  useEffect(() => {
    if (!changed.current || load.current !== "done") return;
    // One save at a time, in order, so a slow save can't land after a newer one.
    saving.current = saving.current
      .then(() => store.save(answers))
      .catch((error: unknown) => console.error("onion-review: couldn't save the answers", error));
  }, [store, answers]);

  // Viewed files on GitHub: read when the review opens, when it's looked at again, and every minute.
  const [viewedOnGitHub, setViewedOnGitHub] = useState<ReadonlySet<string>>(() => new Set());
  const [sync, setSync] = useState<SyncStatus>(viewedSync ? { state: "ok" } : { state: "off" });
  const failed = (error: unknown) => setSync({ state: "failed", error: (error as Error).message });
  const loadViewed = () => {
    viewedSync?.load().then((paths) => {
      setViewedOnGitHub(new Set(paths));
      setSync({ state: "ok" });
    }, failed);
  };
  const refreshViewed = useEffectEvent(loadViewed);
  useEffect(() => {
    if (!viewedSync) return;
    refreshViewed();
    const onReturn = () => {
      if (document.visibilityState === "visible") refreshViewed();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    const timer = setInterval(refreshViewed, VIEWED_REFRESH_MS);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      clearInterval(timer);
    };
  }, [viewedSync]);

  const step = path[Math.min(position.index, path.length - 1)]!;

  useEffect(() => {
    savePosition(reviewKey, stepKey(step));
  }, [reviewKey, step]);

  const update = (change: (current: ReviewAnswers) => ReviewAnswers) => {
    changed.current = true;
    if (load.current === "pending") early.current.push(change);
    setAnswers(change);
  };

  const go = (index: number) => {
    if (index < 0 || index >= path.length) return;
    setPosition({ index, direction: index >= position.index ? 1 : -1 });
  };

  const goToLayer = (layer: LayerId | "summary") =>
    go(layer === "summary" ? path.length - 1 : stepForLayer(path, layer));

  const value: ReviewContextValue = {
    model,
    answers,
    path,
    position,
    step,
    decision: decisionOn(model, step),

    go,
    next: () => {
      if (step.kind === "checkpoint") {
        // A stopped review goes straight to the summary; passing a checkpoint finishes its layer.
        if (layerStatus(answers, step.layer)?.state === "stopped") return goToLayer("summary");
        update((a) => setLayerStatus(a, step.layer, "done", new Date()));
      }
      go(position.index + 1);
    },
    previous: () => go(position.index - 1),
    // Not every group has a page in layer 2 (nothing structural to see); its details page always exists.
    goToGroup: (groupId, layer) => {
      const index = stepForGroup(path, groupId, layer);
      go(index >= 0 ? index : stepForGroup(path, groupId, "details"));
    },
    goToQuestion: (questionId) => {
      const question = model.questionById.get(questionId);
      if (question) go(stepForQuestion(path, question));
    },
    goToLayer,

    answer: (questionId, patch) => update((a) => setAnswer(a, questionId, patch, new Date())),
    visit: (groupId, state) => {
      const next = visitGroup(answers, groupId, state, new Date());
      update((a) => visitGroup(a, groupId, state, new Date()));
      const group = model.groupById.get(groupId);
      if (!viewedSync || !group) return;
      // GitHub follows right away; shown at once, and read back from GitHub if it didn't take.
      const { viewed, unviewed } = viewedChanges(model, next, group);
      setViewedOnGitHub((current) => {
        const updated = new Set(current);
        for (const file of viewed) updated.add(file);
        for (const file of unviewed) updated.delete(file);
        return updated;
      });
      Promise.all([
        viewed.length > 0 ? viewedSync.mark(viewed, true) : undefined,
        unviewed.length > 0 ? viewedSync.mark(unviewed, false) : undefined,
      ]).then(
        () => setSync({ state: "ok" }),
        (error: unknown) => {
          failed(error);
          loadViewed();
        }
      );
    },
    seen: (groupId) => {
      const group = model.groupById.get(groupId);
      return group ? seenState(model, answers, viewedOnGitHub, group) : undefined;
    },
    sync,
    setLayer: (layer, state, note) => update((a) => setLayerStatus(a, layer, state, new Date(), note)),

    diffMode,
    setDiffMode: (mode) => {
      setDiffModeState(mode);
      saveDiffMode(mode);
    },
    helpOpen,
    setHelpOpen,
  };

  const codeComments: CodeComments = {
    comments: answers.lineComments,
    save: ({ id, ...comment }) =>
      update((a) => {
        const existing = id ? a.lineComments.find((c) => c.id === id) : undefined;
        return putLineComment(a, {
          ...existing,
          ...comment,
          id: existing?.id ?? newCommentId(),
          createdAt: existing?.createdAt ?? new Date().toISOString(),
        });
      }),
    remove: (id) => update((a) => removeLineComment(a, id)),
  };

  /** Carries out a shortcut; false when it doesn't apply here, so the key does what it normally does. */
  const onShortcut = (action: ShortcutAction): boolean => {
    // While a dialog is open, its own keys apply (Escape closes it, arrows scroll); the review's don't.
    if (helpOpen) {
      if (action.type !== "help") return false;
      setHelpOpen(false);
      return true;
    }
    if (root.current?.querySelector("dialog[open]")) return false;
    const { decision } = value;
    switch (action.type) {
      case "next":
        value.next();
        return true;
      case "previous":
        value.previous();
        return true;
      case "choose": {
        const option = decision?.options[action.option];
        if (!decision || !option) return false;
        const selected = findAnswer(answers, decision.id)?.optionId === option.id;
        value.answer(decision.id, { optionId: selected ? undefined : option.id });
        return true;
      }
      case "comment": {
        const field = root.current?.querySelector<HTMLTextAreaElement>("[data-current-decision] textarea");
        field?.focus();
        return Boolean(field);
      }
      case "leave-field":
        (document.activeElement as HTMLElement | null)?.blur();
        return true;
      case "reviewed":
      case "skimmed": {
        const groupId = groupOf(step);
        if (!groupId || layerOf(step) !== "details") return false;
        value.visit(groupId, action.type);
        go(position.index + 1);
        return true;
      }
      case "toggle-diff":
        value.setDiffMode(diffMode === "split" ? "unified" : "split");
        return true;
      case "previous-layer":
      case "next-layer": {
        const current = LAYER_ORDER.indexOf(layerOf(step) ?? "summary");
        const target = LAYER_ORDER[current + (action.type === "next-layer" ? 1 : -1)];
        if (target) goToLayer(target);
        return Boolean(target);
      }
      case "help":
        setHelpOpen(true);
        return true;
    }
  };

  useShortcuts(root, shortcuts, onShortcut);

  return (
    <ReviewContext value={value}>
      <CodeCommentsContext value={codeComments}>{children}</CodeCommentsContext>
    </ReviewContext>
  );
}
