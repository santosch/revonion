import type { ReviewAnswers, ReviewBundle } from "@revonion/schema";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createStore } from "zustand";
import {
  answersMatchBundle,
  emptyAnswers,
  findAnswer,
  mergeAnswers,
  sameAnswers,
  putLineComment,
  respondToWarning,
  removeLineComment,
  setAnswer,
  setStop,
  visitGroup,
} from "../model/answers";
import {
  buildPath,
  decisionOn,
  groupOf,
  parentOf,
  stepForGroup,
  stepForKind,
  stepForGroupCode,
  stepForLines,
  stepForQuestion,
  stepKey,
  trail,
  waitsAsHarmless,
} from "../model/path";
import {
  loadDiffMode,
  loadDiffOptions,
  loadPosition,
  saveDiffMode,
  saveDiffOptions,
  savePosition,
  type DiffMode,
  type DiffOptions,
} from "../model/preferences";
import type { ReviewPane } from "../settings/review-panes";
import type { StepLocation } from "../model/location";
import { otherThreads, threadOf, type GitHubReviewSync } from "../model/github-sync";
import { newCommentId } from "../model/line-comments";
import { ActionNeeded, dismissToast, showToast, toastError } from "../model/toasts";
import { buildModel } from "../model/review-model";
import type { ShortcutAction } from "../model/shortcuts";
import {
  AnswersChanged,
  answersStorageKey,
  dropUnsaved,
  keepUnsaved,
  memoryAnswerStore,
  readUnsaved,
  type AnswerStore,
} from "../model/stores";
import { seenState, toMarkViewed, type ViewedSync } from "../model/viewed";
import type { LineCommentInput } from "../code/comments";
import { ReviewContext, type NewRound, type Position, type ReviewContextValue, type SyncStatus } from "./context";
import { useGitHubReview, type GitHubStatus } from "./useGitHubReview";
import { useShortcuts } from "./useShortcuts";
import { useWhileVisible } from "./useWhileVisible";

export interface ReviewProviderProps {
  bundle: ReviewBundle;
  answerStore?: AnswerStore | undefined;
  /** Opens the host's settings at a section, where it has them; else the review opens its own. */
  onOpenSettings?: ((pane: ReviewPane) => void) | undefined;
  /** What the diff does to make less to read, when the host keeps it; else the review keeps its own. */
  diffOptions?: DiffOptions | undefined;
  onDiffOptionsChange?: ((options: DiffOptions) => void) | undefined;
  /** Viewed files on GitHub, if the host can reach them. */
  viewedSync?: ViewedSync | undefined;
  /** The PR's review on GitHub, if the host can reach it. */
  githubSync?: GitHubReviewSync | undefined;
  /** Making a new round for the commits since this one, if the host can. */
  newRound?: NewRound | undefined;
  /** The diff view, when the host keeps it (in its settings); else the review keeps its own. */
  diffMode?: DiffMode | undefined;
  onDiffModeChange?: ((mode: DiffMode) => void) | undefined;
  /** Shortcuts on the whole page, or only while focus is inside the review. */
  shortcuts: "global" | "within";
  /** Where the host keeps the page shown, so back and forward move between pages; else the review keeps it alone. */
  location?: StepLocation | undefined;
  /** The element shortcuts and focus actions are scoped to. */
  root: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/** Saves refused in a row before saving is given up on: another front end can't be that busy. */
const MAX_CONFLICTS = 5;
/** How often answers that couldn't be saved are tried again. */
const SAVE_RETRY_MS = 10_000;

/** Holds a review's state (answers, position, preferences) and the actions on it. */
export function ReviewProvider({
  bundle,
  answerStore,
  viewedSync,
  githubSync,
  newRound,
  diffMode: hostDiffMode,
  onDiffModeChange,
  diffOptions: hostDiffOptions,
  onDiffOptionsChange,
  onOpenSettings,
  shortcuts,
  location,
  root,
  children,
}: ReviewProviderProps) {
  const model = useMemo(() => buildModel(bundle), [bundle]);
  const path = useMemo(() => buildPath(model), [model]);
  const store = useMemo(() => answerStore ?? memoryAnswerStore(), [answerStore]);
  const reviewKey = answersStorageKey(bundle);

  const [answers, setAnswers] = useState<ReviewAnswers>(() => emptyAnswers(bundle));
  // Opens at the page the host's location names (a link, back or forward to this review), else
  // where the reviewer last was.
  const [position, setPosition] = useState<Position>(() => {
    const find = (key: string | null | undefined) => (key ? path.findIndex((step) => stepKey(step) === key) : -1);
    const named = find(location?.current());
    const index = named >= 0 ? named : find(loadPosition(reviewKey));
    return { index: Math.max(0, index), direction: 1 };
  });
  const [ownDiffMode, setOwnDiffMode] = useState<DiffMode>(loadDiffMode);
  const diffMode = hostDiffMode ?? ownDiffMode;
  const [ownDiffOptions, setOwnDiffOptions] = useState<DiffOptions>(loadDiffOptions);
  const diffOptions = hostDiffOptions ?? ownDiffOptions;
  const [settingsShown, setSettingsShown] = useState<ReviewPane | null>(null);
  /** The host's settings, where it has them; else the review's own window. */
  const openSettings = (pane: ReviewPane | null) => {
    if (onOpenSettings) {
      if (pane) onOpenSettings(pane);
      return;
    }
    setSettingsShown(pane);
  };
  // Where goToLines leads, until the page shows it.
  const [sentTo, setSentTo] = useState<{ path: string; id?: string } | null>(null);
  const clearTarget = useCallback(() => setSentTo(null), []);
  // Saved answers load once. Changes made before they arrive are replayed on top of them; nothing
  // is saved until the load settled, and never over answers that failed to load.
  const load = useRef<"pending" | "done" | "failed">("pending");
  const [answersLoaded, setAnswersLoaded] = useState(false);
  const early = useRef<((answers: ReviewAnswers) => ReviewAnswers)[]>([]);
  const changed = useRef(false);
  const saving = useRef<Promise<void>>(Promise.resolve());
  // The answers as last stored that this front end knows: what its saves build on, and the base for
  // merging what another front end saved meanwhile.
  const base = useRef<ReviewAnswers | null>(null);
  // The answers as they are now, so a queued save of an older state can step aside.
  const latest = useRef<ReviewAnswers | null>(null);
  // Answers taken over from the store as they are, which needn't be saved back.
  const quiet = useRef<ReviewAnswers | null>(null);
  // Saves refused one after another; a store that refuses every save is given up on.
  const conflicts = useRef(0);
  const [unsaved, setUnsaved] = useState<{ error: string; kept: boolean } | null>(null);
  // Reading the saved answers again after it failed.
  const [loadTry, setLoadTry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    store.load().then(
      (loaded) => {
        if (cancelled) return;
        // Read after it failed before: what was said about it is over (a save says if it fails).
        if (load.current === "failed") {
          setUnsaved(null);
          dismissToast("unsaved");
        }
        load.current = "done";
        setAnswersLoaded(true);
        const stored = loaded && answersMatchBundle(loaded, bundle) ? loaded : null;
        // Answers this browser kept because they couldn't be saved come first: merged with what
        // was stored meanwhile, and saved.
        const kept = readUnsaved(bundle);
        const keptAnswers = kept && answersMatchBundle(kept.answers, bundle) ? kept : null;
        base.current = stored;
        if (keptAnswers) {
          changed.current = true;
          const merged = stored
            ? mergeAnswers(keptAnswers.base, keptAnswers.answers, stored)
            : { ...keptAnswers.answers, revision: 0 };
          setAnswers(early.current.reduce((doc, change) => change(doc), merged));
        } else if (stored) {
          setAnswers(early.current.reduce((doc, change) => change(doc), stored));
        } else if (early.current.length > 0) {
          setAnswers((doc) => ({ ...doc })); // nothing to load: save what's there
        }
        early.current = [];
      },
      (error: unknown) => {
        if (cancelled) return;
        load.current = "failed";
        // Nothing is saved over answers that couldn't be read; changes are kept in the browser, and
        // reading is tried again (the server may be back).
        setUnsaved({ error: `Couldn't load the saved answers: ${(error as Error).message}`, kept: false });
        retry = setTimeout(() => setLoadTry((n) => n + 1), SAVE_RETRY_MS);
      }
    );
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [store, bundle, loadTry]);

  /** A save that didn't work: the answers stay in the browser, and saving is tried again. */
  const notSaved = (error: unknown, now: ReviewAnswers) => {
    const kept = keepUnsaved(bundle, { base: base.current, answers: now });
    setUnsaved({ error: (error as Error).message, kept });
    if (error instanceof ActionNeeded) toastError(error, "");
    else {
      showToast({
        id: "unsaved",
        tone: "error",
        title: "Your answers aren't saved",
        text: `${(error as Error).message}. ${kept ? "They're kept in this browser and saved as soon as it works again." : "Saving is tried again; keep this window open."}`,
      });
    }
  };

  useEffect(() => {
    latest.current = answers;
    if (!changed.current) return;
    if (load.current === "failed") {
      notSaved(new Error("the saved answers couldn't be loaded"), answers);
      return;
    }
    if (load.current !== "done") return;
    if (quiet.current === answers) return;
    // One save at a time, in order; only the newest state is saved, on top of the last stored one.
    saving.current = saving.current
      .then(async () => {
        if (answers !== latest.current) return;
        const known = base.current;
        try {
          const stored = await store.save({ ...answers, revision: known?.revision ?? 0 });
          if (stored) base.current = stored;
          conflicts.current = 0;
          dropUnsaved(bundle);
          setUnsaved(null);
          dismissToast("unsaved");
        } catch (error) {
          if (!(error instanceof AnswersChanged)) {
            notSaved(error, answers);
            return;
          }
          // A store that refuses every save would otherwise be asked again for ever.
          if (++conflicts.current > MAX_CONFLICTS) {
            notSaved(new Error("the store refuses every save"), answers);
            return;
          }
          // Another front end saved meanwhile: its answers and ours together, saved again. Ours
          // are based on what was taken over last (a read while saving may have taken over more).
          const theirs = error.current;
          const ours = base.current;
          base.current = theirs;
          setAnswers((now) =>
            theirs && answersMatchBundle(theirs, bundle) ? mergeAnswers(ours, now, theirs) : { ...now }
          );
        }
      })
      .catch((error: unknown) => notSaved(error, answers));
  }, [store, answers]);

  // Answers that aren't saved are saved again every little while, and when the browser is back online.
  useEffect(() => {
    if (!unsaved || load.current !== "done") return;
    const again = () => {
      conflicts.current = 0;
      setAnswers((now) => ({ ...now }));
    };
    const timer = setInterval(again, SAVE_RETRY_MS);
    globalThis.addEventListener("online", again);
    return () => {
      clearInterval(timer);
      globalThis.removeEventListener("online", again);
    };
  }, [unsaved]);

  // Answers another front end saved meanwhile: read when the review is looked at again and every
  // minute while it's visible. Taken over as they are when nothing changed here, else merged.
  useWhileVisible(() => {
    store.load().then(
      (stored) => {
        const known = base.current;
        if (!stored || !answersMatchBundle(stored, bundle) || stored.revision <= (known?.revision ?? 0)) return;
        base.current = stored;
        setAnswers((now) => {
          if (known ? !sameAnswers(now, known) : changed.current) return mergeAnswers(known, now, stored);
          quiet.current = stored;
          return stored;
        });
      },
      () => undefined
    );
  }, answersLoaded);

  // Viewed files on GitHub: read when the review opens, when it's looked at again and every minute
  // while it's visible. Files whose groups are all done here are ticked there (reconciled after
  // every change, so nothing is missed: answers that arrive late, a sync that failed before).
  const [viewedOnGitHub, setViewedOnGitHub] = useState<ReadonlySet<string> | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [markError, setMarkError] = useState<string | null>(null);
  // Files that changed after the reviewed commit: never ticked, since nobody reviewed those changes.
  const [changedSince, setChangedSince] = useState<ReadonlySet<string>>(() => new Set());
  const reads = useRef(0); // only the latest read counts
  const marking = useRef(new Set<string>()); // files being ticked right now

  useWhileVisible(() => {
    if (!viewedSync) return;
    const read = ++reads.current;
    viewedSync.load().then(
      (paths) => {
        if (read !== reads.current) return;
        setViewedOnGitHub(new Set(paths));
        setReadError(null);
      },
      (error: unknown) => {
        if (read !== reads.current) return;
        setReadError((error as Error).message);
        toastError(error, "Viewed files can't be read from GitHub", "viewed");
      }
    );
  }, Boolean(viewedSync));

  useEffect(() => {
    // Only once both sides are known: the saved answers and GitHub's state.
    if (!viewedSync || !viewedOnGitHub || load.current === "pending") return;
    const paths = toMarkViewed(model, answers, viewedOnGitHub).filter(
      (p) => !marking.current.has(p) && !changedSince.has(p)
    );
    if (paths.length === 0) return;
    for (const p of paths) marking.current.add(p);
    viewedSync
      .mark(paths)
      .then(
        ({ failed, changed: moved }) => {
          const ticked = paths.filter((p) => !failed.includes(p) && !moved.includes(p));
          setViewedOnGitHub((current) => new Set([...(current ?? []), ...ticked]));
          if (moved.length > 0) setChangedSince((current) => new Set([...current, ...moved]));
          setMarkError(failed.length > 0 ? `GitHub didn't take ${failed.join(", ")}` : null);
          if (failed.length === 0) dismissToast("viewed");
        },
        (error: unknown) => {
          setMarkError((error as Error).message);
          toastError(error, "Viewed files aren't ticked on GitHub", "viewed");
        }
      )
      .finally(() => {
        for (const p of paths) marking.current.delete(p);
      });
  }, [viewedSync, viewedOnGitHub, changedSince, answers, model]);

  // A shorter path (a new bundle) can leave the position past its end.
  const here = Math.min(position.index, path.length - 1);
  const step = path[here]!;

  useEffect(() => {
    savePosition(reviewKey, stepKey(step));
  }, [reviewKey, step]);

  // The host's location follows the page: a move is a new entry in its history, the page the review
  // opens at only takes the place of the entry it opened with.
  const placed = useRef(false);
  useEffect(() => {
    if (!location) return;
    const key = stepKey(step);
    if (location.current() !== key) {
      if (placed.current) location.navigate(key);
      else location.name(key);
    }
    placed.current = true;
  }, [location, step]);
  // Back and forward in the host's history move to the page it names.
  useEffect(
    () =>
      location?.listen((key) => {
        const index = key ? path.findIndex((s) => stepKey(s) === key) : -1;
        if (index >= 0) setPosition((p) => ({ index, direction: index >= p.index ? 1 : -1 }));
      }),
    [location, path]
  );

  const update = (change: (current: ReviewAnswers) => ReviewAnswers) => {
    changed.current = true;
    if (load.current === "pending") early.current.push(change);
    setAnswers(change);
  };

  const github = useGitHubReview({ model, answers, update, ready: answersLoaded, sync: githubSync });

  const go = (index: number) => {
    if (index < 0 || index >= path.length) return;
    setPosition({ index, direction: index >= here ? 1 : -1 });
  };

  /** Switches the diff view: the host's, if it keeps it, else the review's own, remembered here. */
  const changeDiffMode = (mode: DiffMode) => {
    if (hostDiffMode) {
      onDiffModeChange?.(mode);
      return;
    }
    setOwnDiffMode(mode);
    saveDiffMode(mode);
  };

  /** Changes what the diff does: the host's options, if it keeps them, else the review's own. */
  const changeDiffOptions = (options: DiffOptions) => {
    if (hostDiffOptions) {
      onDiffOptionsChange?.(options);
      return;
    }
    setOwnDiffOptions(options);
    saveDiffOptions(options);
  };

  /** The groups the current page lets you mark as seen: its group, or all on the harmless page. */
  const seenHere = useMemo((): { groupIds: string[]; state: "reviewed" | "skimmed" } | undefined => {
    if (step.kind === "harmless") {
      return { groupIds: model.groups.filter((g) => waitsAsHarmless(model, g)).map((g) => g.id), state: "skimmed" };
    }
    const group = model.groupById.get(groupOf(step) ?? "");
    if (!group) return undefined;
    return { groupIds: [group.id], state: group.triage.level === "needs-you" ? "reviewed" : "skimmed" };
  }, [model, step]);

  /** The top-level rows of the sidebar, as places in the path. */
  const topLevel = path.flatMap((_, index) => (parentOf(path, index) === undefined ? [index] : []));

  const seen = useCallback(
    (groupId: string) => {
      const group = model.groupById.get(groupId);
      return group ? seenState(model, answers, viewedOnGitHub ?? new Set(), group) : undefined;
    },
    [model, answers, viewedOnGitHub]
  );
  const shownPosition = here === position.index ? position : { ...position, index: here };
  const lineThreads = useMemo(() => otherThreads(answers, github.review), [answers, github.review]);
  const onGitHub = useCallback(
    (id: string) => ({
      record: answers.github.comments.find((r) => r.key === `line:${id}`),
      thread: threadOf(answers, github.review, `line:${id}`),
    }),
    [answers, github.review]
  );

  // What the actions do, as of this render; the store's actions call these, so they never change.
  const act = {
    go,
    next: () => go(here + 1),
    previous: () => go(here - 1),
    goToGroup: (groupId: string) => go(stepForGroup(path, groupId)),
    goToQuestion: (questionId: string) => go(stepForQuestion(path, questionId)),
    goToSummary: () => go(stepForKind(path, "summary")),
    goToLines: (at: { path: string; side: "old" | "new"; startLine: number }, id?: string, groupId?: string) => {
      const index = groupId ? stepForGroupCode(path, groupId) : stepForLines(model, path, at);
      if (index < 0) return;
      setSentTo({ path: at.path, ...(id ? { id } : {}) });
      go(index);
    },
    clearTarget,
    markSeenAndNext: () => {
      if (!seenHere) return;
      update((a) => seenHere.groupIds.reduce((acc, id) => visitGroup(acc, id, seenHere.state, new Date()), a));
      go(here + 1);
    },
    stop: (note?: string) => {
      const where = trail(model, path, here)
        .map((crumb) => crumb.label)
        .join(" › ");
      update((a) => setStop(a, { where, ...(note ? { note } : {}) }, new Date()));
      go(stepForKind(path, "summary"));
    },
    resume: () => update((a) => setStop(a, null, new Date())),
    answer: (questionId: string, patch: { optionId?: string | undefined; comment?: string | undefined }) =>
      update((a) => setAnswer(a, questionId, patch, new Date())),
    visit: (groupId: string, state: "skimmed" | "reviewed" | null) =>
      update((a) => visitGroup(a, groupId, state, new Date())),
    setSummary: (text: string) =>
      update((a) => {
        const next: ReviewAnswers = { ...a, summary: text };
        if (!text) delete next.summary;
        return next;
      }),
    respondToWarning: (
      warningId: string,
      response: { state: "dismissed" } | { state: "commented"; lineCommentId: string } | null
    ) => update((a) => respondToWarning(a, warningId, response, new Date())),
    saveLineComment: ({ id: given, ...comment }: LineCommentInput) => {
      const id = given ?? newCommentId();
      update((a) => {
        const existing = a.lineComments.find((c) => c.id === id);
        return putLineComment(a, {
          ...existing,
          ...comment,
          id,
          createdAt: existing?.createdAt ?? new Date().toISOString(),
        });
      });
      return id;
    },
    removeLineComment: (id: string) => update((a) => removeLineComment(a, id)),
    setDiffMode: changeDiffMode,
    setDiffOptions: changeDiffOptions,
    openSettings,
  };
  const latestAct = useRef(act);
  useLayoutEffect(() => {
    latestAct.current = act;
  });
  const [actions] = useState(() => stableActions(Object.keys(act) as (keyof typeof act)[], () => latestAct.current));
  const latestGitHub = useRef(github);
  useLayoutEffect(() => {
    latestGitHub.current = github;
  });
  const [githubActions] = useState(() =>
    stableActions(
      ["reply", "resolve", "deleteReply", "submit", "commentOnPr", "editReview"],
      () => latestGitHub.current
    )
  );

  const githubStatus = useMemo<GitHubStatus>(
    () => ({
      available: github.available,
      review: github.review,
      sending: github.sending,
      error: github.error,
      canCommentOnPr: github.canCommentOnPr,
      canEditReview: github.canEditReview,
      ...githubActions,
    }),
    [
      github.available,
      github.review,
      github.sending,
      github.error,
      github.canCommentOnPr,
      github.canEditReview,
      githubActions,
    ]
  );
  const sync = useMemo<SyncStatus>(
    () =>
      !viewedSync
        ? { state: "off" }
        : markError || readError
          ? { state: "failed", error: (markError ?? readError)!, changedSince: [...changedSince] }
          : { state: "ok", changedSince: [...changedSince] },
    [viewedSync, markError, readError, changedSince]
  );

  const value: ReviewContextValue = {
    model,
    answers,
    path,
    position: shownPosition,
    step,
    decision: decisionOn(model, step),
    target: sentTo,
    seenHere,
    seen,
    sync,
    unsaved,
    github: githubStatus,
    lineThreads,
    onGitHub,
    newRound,
    diffMode,
    diffOptions,
    settingsShown,
    ...actions,
  };
  // The store takes each new state once it is rendered; only what changed renders again.
  const [reviewStore] = useState(() => createStore<ReviewContextValue>(() => value));
  useLayoutEffect(() => {
    reviewStore.setState(value, true);
  });

  /** Carries out a shortcut; false when it doesn't apply here, so the key does what it normally does. */
  const onShortcut = (action: ShortcutAction): boolean => {
    // While a dialog is open, its own keys apply (Escape closes it, arrows scroll); the review's don't.
    // The host's dialogs too (its settings over the review).
    if (document.querySelector("dialog[open]")) return false;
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
      case "seen": {
        if (!value.seenHere) return false;
        value.markSeenAndNext();
        return true;
      }
      case "toggle-diff":
        value.setDiffMode(diffMode === "split" ? "unified" : "split");
        return true;
      case "previous-item":
      case "next-item": {
        // The top-level row this page is under, then the one before or after it.
        let row = here;
        for (let up = parentOf(path, row); up !== undefined; up = parentOf(path, row)) row = up;
        const at = topLevel.indexOf(row);
        const target = action.type === "next-item" ? topLevel[at + 1] : row !== here ? row : topLevel[at - 1];
        if (target === undefined) return false;
        go(target);
        return true;
      }
      case "help":
        openSettings("keyboard");
        return true;
    }
  };

  useShortcuts(root, shortcuts, onShortcut);

  return <ReviewContext value={reviewStore}>{children}</ReviewContext>;
}

/**
 * Functions under `names` that call the latest of `latest()`'s, so they stay the same from render
 * to render and a component that takes one never renders again for it.
 */
function stableActions<T extends object, K extends keyof T & string>(names: readonly K[], latest: () => T): Pick<T, K> {
  return Object.fromEntries(
    names.map((name) => [name, (...args: unknown[]) => (latest()[name] as (...args: unknown[]) => unknown)(...args)])
  ) as Pick<T, K>;
}
