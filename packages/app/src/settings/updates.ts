import type { UpdateStatus } from "@revonion/schema";
import { useCallback, useEffect, useState } from "react";
import { loadUpdates } from "../local-server";

// Whether a newer Revonion is out: asked when the app runs on the server, and every hour after
// (the server itself asks GitHub or npm only every few hours); asked again now when the reviewer
// checks in the settings.

const POLL_MS = 60 * 60 * 1000;

export interface Updates {
  /** The last answer; null until there is one. */
  status: UpdateStatus | null;
  checking: boolean;
  /** Why the server couldn't be asked. */
  error: string | null;
  /** Asks the server to check now. */
  check: () => void;
}

export function useUpdates(onServer: boolean): Updates {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(
    (fresh: boolean) =>
      loadUpdates(fresh).then(
        (next) => {
          setStatus(next);
          setError(null);
        },
        (reason: unknown) => setError((reason as Error).message)
      ),
    []
  );

  useEffect(() => {
    if (!onServer) return;
    void ask(false);
    const timer = setInterval(() => void ask(false), POLL_MS);
    return () => clearInterval(timer);
  }, [onServer, ask]);

  // Only a check the reviewer asked for shows that it's checking.
  const check = () => {
    setChecking(true);
    void ask(true).finally(() => setChecking(false));
  };
  return { status, checking, error, check };
}
