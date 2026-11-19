import {
  AGENTS,
  RUNNERS,
  WRITING_STYLES,
  type Agent,
  type Generation,
  type PrLists,
  type PrRef,
  type ReviewSummary,
  type Runner,
  type WritingStyle,
} from "@revonion/schema";
import { readChoice, writePreference } from "@revonion/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildDashboard } from "../dashboard";
import { cancelGeneration, listGenerations, listPrs, listReviews, startGeneration } from "../local-server";

const RUNNER_KEY = "revonion:runner";
const STYLE_KEY = "revonion:style";
const AGENT_KEY = "revonion:agent";
/** How often running generations are asked about. */
const POLL_MS = 2000;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** GitHub's lists as last read, so the next start shows them at once while GitHub is asked again. */
const PRS_CACHE_KEY = "revonion:prs";

function cachedPrs(): PrLists | null {
  try {
    const cached = JSON.parse(localStorage.getItem(PRS_CACHE_KEY) ?? "null") as PrLists | null;
    return cached && Array.isArray(cached.reviewRequested) && Array.isArray(cached.mine) && cached.viewer
      ? cached
      : null;
  } catch {
    return null;
  }
}

function cachePrs(prs: PrLists) {
  try {
    localStorage.setItem(PRS_CACHE_KEY, JSON.stringify(prs));
  } catch {
    // Without storage, the next start asks GitHub first.
  }
}

/**
 * The dashboard's data, kept fresh: the reviews on this machine, the PRs GitHub lists, and the
 * generations the server runs. All is read when the dashboard shows and when the window comes back
 * into view; generations are polled while one runs.
 */
export function useDashboard(initialReviews: ReviewSummary[]) {
  const [reviews, setReviews] = useState(initialReviews);
  // What GitHub listed last time shows at once; the answer to asking again replaces it in place.
  const [prs, setPrs] = useState<PrLists | null>(cachedPrs);
  const [prsError, setPrsError] = useState<string | null>(null);
  const [prsLoading, setPrsLoading] = useState(false);
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [generationsError, setGenerationsError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [runner, setRunner] = useState<Runner>(() => readChoice(RUNNER_KEY, RUNNERS, "local"));
  const [style, setStyle] = useState<WritingStyle>(() => readChoice(STYLE_KEY, WRITING_STYLES, "ste"));
  const [agent, setAgent] = useState<Agent>(() => readChoice(AGENT_KEY, AGENTS, "claude-code"));
  // Generations seen finished, so a newly finished one reads the reviews again.
  const finished = useRef(new Set<string>());
  // The newest change to the generations; an answer to an older request is out of date.
  const generationsVersion = useRef(0);
  // The newest request for GitHub's lists.
  const prsVersion = useRef(0);

  const loadReviews = useCallback(async () => {
    const list = await listReviews();
    if (Array.isArray(list)) setReviews(list);
  }, []);

  const loadPrs = useCallback(async () => {
    // Asked again before an answer came (the window came back into view): only the newest counts.
    const version = ++prsVersion.current;
    setPrsLoading(true);
    try {
      const lists = await listPrs();
      if (version !== prsVersion.current) return;
      setPrs(lists);
      cachePrs(lists);
      setPrsError(null);
    } catch (error) {
      if (version === prsVersion.current) setPrsError(message(error));
    } finally {
      if (version === prsVersion.current) setPrsLoading(false);
    }
  }, []);

  const loadGenerations = useCallback(async () => {
    const version = ++generationsVersion.current;
    try {
      const list = await listGenerations();
      if (version !== generationsVersion.current) return;
      const newlyDone = list.some((g) => g.state === "done" && !finished.current.has(g.id));
      for (const g of list) if (g.state !== "running") finished.current.add(g.id);
      // The new review first, so the row doesn't show "no review" in between.
      if (newlyDone) await loadReviews();
      setGenerations(list);
      setGenerationsError(null);
    } catch (error) {
      if (version === generationsVersion.current) setGenerationsError(message(error));
    }
  }, [loadReviews]);

  const refresh = useCallback(async () => {
    setStartError(null);
    await Promise.all([loadReviews(), loadPrs(), loadGenerations()]);
  }, [loadReviews, loadPrs, loadGenerations]);

  useEffect(() => {
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const running = generations.some((g) => g.state === "running");
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void loadGenerations();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, loadGenerations]);

  /**
   * Starts generating a PR's review (with `newRound`, only if the newest round doesn't cover the PR's
   * head); false if the server refused (the reason is in `errors`).
   */
  const generate = useCallback(
    async (pr: PrRef, newRound = false) => {
      setStartError(null);
      try {
        const started = await startGeneration(pr, runner, { style, agent }, { newRound });
        generationsVersion.current++;
        setGenerations((list) => [started, ...list]);
        return true;
      } catch (error) {
        setStartError(message(error));
        return false;
      }
    },
    [runner, style, agent]
  );

  /** Stops a running generation; the list shows it as cancelled once it has stopped. */
  const cancel = useCallback(
    async (generation: Generation) => {
      setStartError(null);
      try {
        await cancelGeneration(generation.id);
      } catch (error) {
        setStartError(message(error));
      }
      await loadGenerations();
    },
    [loadGenerations]
  );

  const changeRunner = (next: Runner) => {
    setRunner(next);
    writePreference(RUNNER_KEY, next);
  };
  const changeAgent = (next: Agent) => {
    setAgent(next);
    writePreference(AGENT_KEY, next);
  };
  const changeStyle = (next: WritingStyle) => {
    setStyle(next);
    writePreference(STYLE_KEY, next);
  };

  const dashboard = useMemo(() => buildDashboard(prs, reviews, generations), [prs, reviews, generations]);

  return {
    dashboard,
    /** Who is signed in to GitHub, once the lists are read. */
    viewer: prs?.viewer,
    /** Whether there are lists to show (read now or last time), or reading them failed. */
    prsLoaded: prs !== null || prsError !== null,
    /** GitHub is being asked for the lists right now. */
    prsLoading,
    errors: { prs: prsError, generations: generationsError, start: startError },
    clearStartError: () => setStartError(null),
    runner,
    setRunner: changeRunner,
    style,
    setStyle: changeStyle,
    agent,
    setAgent: changeAgent,
    generate,
    cancel,
    refresh,
  };
}
