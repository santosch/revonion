import type { Generation, PrRef } from "@revonion/schema";
import { showToast, toastError, type NewRound } from "@revonion/ui";
import { useEffect, useRef, useState } from "react";
import { listGenerations, loadReview, prKey, startGeneration } from "./local-server";
import type { LoadResult } from "./load-bundle";
import type { GenerationSettings } from "./settings/generation";

/** How often a running round is asked about. */
const POLL_MS = 2000;

const samePr = (a: PrRef, b: PrRef) => prKey(a) === prKey(b);

/**
 * A new round of an open review, for the commits that came in since: started from the review,
 * followed while it's made (also one started on the dashboard), and opened in place of the review
 * when it's done.
 */
export function useNewRound(
  pr: PrRef | null,
  settings: GenerationSettings,
  onDone: (loaded: LoadResult) => void
): NewRound | undefined {
  const [state, setState] = useState<NewRound["state"]>({ kind: "idle" });
  const [running, setRunning] = useState<string | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  const key = pr ? prKey(pr) : null;

  // A round of this PR already being made (from the dashboard) shows here too.
  useEffect(() => {
    if (!pr) return;
    let cancelled = false;
    listGenerations().then(
      (list) => {
        const made = list.find((g) => g.state === "running" && samePr(g.pr, pr));
        if (!cancelled && made) setRunning(made.id);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, [key]);

  useEffect(() => {
    if (!running || !pr) return;
    let cancelled = false;
    const follow = async () => {
      let generation: Generation | undefined;
      try {
        generation = (await listGenerations()).find((g) => g.id === running);
      } catch {
        return; // said by the request itself; asked again
      }
      if (cancelled || !generation) return;
      if (generation.state === "running") {
        setState({ kind: "running", step: generation.log.at(-1)?.message });
        return;
      }
      setRunning(null);
      if (generation.state !== "done") {
        const error = generation.error ?? "It was stopped.";
        setState({ kind: "failed", error });
        showToast({ tone: "error", title: "The re-check didn't finish", text: error });
        return;
      }
      const loaded = await loadReview(pr);
      if (cancelled) return;
      setState({ kind: "idle" });
      if (!loaded.ok) {
        showToast({ tone: "error", title: "The new round doesn't open", text: loaded.error });
        return;
      }
      showToast({
        tone: "done",
        title: `Round ${loaded.bundle.round.number} is ready`,
        text: "It covers the commits that came in since the last one. You're on its big picture.",
      });
      done.current(loaded);
    };
    void follow();
    const timer = setInterval(() => void follow(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running, key]);

  if (!pr) return undefined;
  return {
    state,
    start: () => {
      setState({ kind: "running", step: "Starting…" });
      startGeneration(pr, settings.runner, settings.analysis, { newRound: true }).then(
        (generation) => setRunning(generation.id),
        (error: unknown) => {
          setState({ kind: "failed", error: (error as Error).message });
          toastError(error, "The re-check didn't start");
        }
      );
    },
  };
}
