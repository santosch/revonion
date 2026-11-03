import type { Generation, PrLists, PrRef, ReviewSummary, Runner } from "@onion-review/schema";
import { readPreference, writePreference } from "@onion-review/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildDashboard } from "../dashboard";
import { listGenerations, listPrs, listReviews, startGeneration } from "../local-server";

const RUNNER_KEY = "onion-review:runner";
/** How often running generations are asked about. */
const POLL_MS = 2000;

const message = (error: unknown) => (error as Error).message;

/**
 * The dashboard's data, kept fresh: the reviews on this machine, the PRs GitHub lists, and the
 * generations the server runs. All is read when the dashboard shows and when the window comes back
 * into view; generations are polled while one runs.
 */
export function useDashboard(initialReviews: ReviewSummary[]) {
  const [reviews, setReviews] = useState(initialReviews);
  const [prs, setPrs] = useState<PrLists | null>(null);
  const [prsError, setPrsError] = useState<string | null>(null);
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [generationsError, setGenerationsError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [runner, setRunner] = useState<Runner>(() =>
    readPreference(RUNNER_KEY) === "github-actions" ? "github-actions" : "local"
  );
  // Generations seen finished, so a newly finished one reads the reviews again.
  const finished = useRef(new Set<string>());

  const loadReviews = useCallback(async () => {
    const list = await listReviews();
    if (Array.isArray(list)) setReviews(list);
  }, []);

  const loadPrs = useCallback(async () => {
    try {
      setPrs(await listPrs());
      setPrsError(null);
    } catch (error) {
      setPrsError(message(error));
    }
  }, []);

  const loadGenerations = useCallback(async () => {
    try {
      const list = await listGenerations();
      setGenerations(list);
      setGenerationsError(null);
      const newlyDone = list.filter((g) => g.state === "done" && !finished.current.has(g.id));
      for (const g of list) if (g.state !== "running") finished.current.add(g.id);
      if (newlyDone.length > 0) await loadReviews();
    } catch (error) {
      setGenerationsError(message(error));
    }
  }, [loadReviews]);

  const refresh = useCallback(
    () => Promise.all([loadReviews(), loadPrs(), loadGenerations()]),
    [loadReviews, loadPrs, loadGenerations]
  );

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

  const generate = useCallback(
    async (pr: PrRef) => {
      setStartError(null);
      try {
        const started = await startGeneration(pr, runner);
        setGenerations((list) => [started, ...list]);
      } catch (error) {
        setStartError(message(error));
      }
    },
    [runner]
  );

  const changeRunner = (next: Runner) => {
    setRunner(next);
    writePreference(RUNNER_KEY, next);
  };

  const dashboard = useMemo(() => buildDashboard(prs, reviews, generations), [prs, reviews, generations]);

  return {
    dashboard,
    /** Whether GitHub's lists have been read (or failed to). */
    prsLoaded: prs !== null || prsError !== null,
    errors: { prs: prsError, generations: generationsError, start: startError },
    runner,
    setRunner: changeRunner,
    generate,
    refresh,
  };
}
