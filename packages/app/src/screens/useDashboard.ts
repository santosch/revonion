import type { Generation, PrListing, PrLists, PrRef, ReviewSummary } from "@revonion/schema";
import { toastError } from "@revonion/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildDashboard } from "../dashboard";
import {
  cancelGeneration,
  findPr,
  listGenerations,
  listPrs,
  listReviews,
  prKey,
  samePr,
  startGeneration,
} from "../local-server";
import type { GenerationSettings } from "../settings/generation";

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
 * into view; generations are polled while one runs. A PR pasted into the search is looked up.
 */
export function useDashboard(
  initialReviews: ReviewSummary[],
  settings: GenerationSettings,
  /** A PR pasted into the search: looked up on GitHub when it's in neither of its lists. */
  lookup: PrRef | null = null
) {
  const [reviews, setReviews] = useState(initialReviews);
  // What GitHub listed last time shows at once; the answer to asking again replaces it in place.
  const [prs, setPrs] = useState<PrLists | null>(cachedPrs);
  const [prsError, setPrsError] = useState<string | null>(null);
  const [prsLoading, setPrsLoading] = useState(false);
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [generationsError, setGenerationsError] = useState<string | null>(null);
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
   * head); false if the server refused (a message says why).
   */
  const generate = useCallback(
    async (pr: PrRef, newRound = false) => {
      try {
        const started = await startGeneration(
          pr,
          settings.runner,
          { style: settings.style, agent: settings.agent },
          { newRound }
        );
        generationsVersion.current++;
        setGenerations((list) => [started, ...list]);
        return true;
      } catch (error) {
        toastError(error, `The review of ${prKey(pr)} didn't start`);
        return false;
      }
    },
    [settings.runner, settings.style, settings.agent]
  );

  /** Stops a running generation; the list shows it as cancelled once it has stopped. */
  const cancel = useCallback(
    async (generation: Generation) => {
      try {
        await cancelGeneration(generation.id);
      } catch (error) {
        toastError(error, "The review didn't stop");
      }
      await loadGenerations();
    },
    [loadGenerations]
  );

  // The pasted PR, as GitHub lists it: looked up once per PR, unless one of the lists has it.
  const lookupKey = lookup ? prKey(lookup) : null;
  const listed =
    lookup !== null && [...(prs?.reviewRequested ?? []), ...(prs?.mine ?? [])].some((l) => samePr(l, lookup));
  const [found, setFound] = useState<{
    key: string;
    pasted: PrRef;
    listing: PrListing | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    if (!lookup || listed) return;
    const key = prKey(lookup);
    let current = true;
    findPr(lookup).then(
      (listing) => current && setFound({ key, pasted: lookup, listing, error: null }),
      (error: unknown) => current && setFound({ key, pasted: lookup, listing: null, error: message(error) })
    );
    return () => {
      current = false;
    };
    // The PR is the lookup, by its key.
  }, [lookupKey, listed]);
  const lookedUp =
    lookup === null || listed
      ? null
      : found?.key === lookupKey
        ? found
        : { key: prKey(lookup), pasted: lookup, listing: null, error: null };

  // Found, it's the state itself: the same object until the next answer.
  const result = lookedUp?.listing ? lookedUp : null;
  const dashboard = useMemo(
    () => buildDashboard(prs, reviews, generations, result),
    [prs, reviews, generations, result]
  );

  return {
    dashboard,
    /** Who is signed in to GitHub, once the lists are read. */
    viewer: prs?.viewer,
    /** Whether there are lists to show (read now or last time), or reading them failed. */
    prsLoaded: prs !== null || prsError !== null,
    /** GitHub is being asked for the lists right now. */
    prsLoading,
    errors: { prs: prsError, generations: generationsError },
    /** The pasted PR's lookup: under way (no listing, no error), found, or why not. */
    lookup: lookedUp,
    generate,
    cancel,
    refresh,
  };
}
