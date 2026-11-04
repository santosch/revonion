import { answersStorageKey, localStorageAnswerStore, Revonion, ReviewSkeleton } from "@revonion/ui";
import { FolderOpen, LayoutList } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { loadDemo, loadUrl, type LoadResult } from "./load-bundle";
import type { ReviewSummary } from "@revonion/schema";
import {
  keepServerAlive,
  listReviews,
  loadReview,
  parsePrParam,
  prParam,
  serverAnswerStore,
  serverGitHubReview,
  serverViewedSync,
} from "./local-server";
import { Dashboard } from "./screens/Dashboard";
import { Locked } from "./screens/Locked";
import { Welcome } from "./screens/Welcome";
import { iconButton } from "./styles";
import { loadTheme, saveTheme, type Theme } from "./theme";
import { ThemeToggle } from "./ThemeToggle";

/** Reads ?demo, ?bundle=<url> or ?review=<owner/repo/number> so a review can be linked to. */
function initialRequest() {
  const params = new URLSearchParams(window.location.search);
  if (params.has("demo")) return loadDemo;
  const url = params.get("bundle");
  if (url) return () => loadUrl(url);
  const pr = parsePrParam(params.get("review") ?? "");
  return pr ? () => loadReview(pr) : null;
}

function setQuery(query: string) {
  window.history.replaceState(null, "", `${window.location.pathname}${query}`);
}

export function App() {
  const [result, setResult] = useState<LoadResult | null>(null);
  const [loading, setLoading] = useState(() => initialRequest() !== null);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  // The reviews on this machine when the app runs on `revonion serve`, null on a static host;
  // undefined until known.
  const [reviews, setReviews] = useState<ReviewSummary[] | "locked" | null>();

  useEffect(() => {
    const request = initialRequest();
    if (!request) return;
    let cancelled = false;
    void request().then((loaded) => {
      if (cancelled) return;
      setResult(loaded);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const bundle = result?.ok ? result.bundle : null;
  const fromServer = result?.ok === true && result.kind === "service";

  // Which screen the app shows without a review depends on its host (asked once; the dashboard
  // keeps its list fresh itself).
  const hostUnknown = reviews === undefined;
  useEffect(() => {
    if (!hostUnknown) return;
    let cancelled = false;
    void listReviews().then((list) => {
      if (!cancelled) setReviews(list);
    });
    return () => {
      cancelled = true;
    };
  }, [hostUnknown]);

  const onServer = fromServer || Array.isArray(reviews);
  useEffect(() => (onServer ? keepServerAlive() : undefined), [onServer]);

  // Reviews from the server keep their answers there, and sync viewed files and the review itself
  // with GitHub; others keep answers in this browser.
  const store = useMemo(
    () =>
      bundle
        ? fromServer
          ? serverAnswerStore(bundle.pr, bundle.round.number)
          : localStorageAnswerStore(answersStorageKey(bundle))
        : null,
    [bundle, fromServer]
  );
  const viewedSync = useMemo(
    () => (bundle && fromServer ? serverViewedSync(bundle.pr, bundle.pr.headSha) : undefined),
    [bundle, fromServer]
  );
  const githubSync = useMemo(
    () => (bundle && fromServer ? serverGitHubReview(bundle.pr, bundle.pr.headSha) : undefined),
    [bundle, fromServer]
  );

  const open = (loaded: LoadResult) => {
    setResult(loaded);
    if (loaded.ok && loaded.kind === "service") setQuery(`?review=${prParam(loaded.bundle.pr)}`);
    else if (loaded.ok && loaded.kind === "demo") setQuery("?demo");
    else if (loaded.ok && loaded.kind === "url") setQuery(`?bundle=${encodeURIComponent(loaded.source)}`);
    else setQuery("");
  };

  const changeTheme = (next: Theme) => {
    setTheme(next);
    saveTheme(next);
  };

  if (loading) return <ReviewSkeleton theme={theme} />;

  if (bundle && store) {
    return (
      <Revonion
        key={`${answersStorageKey(bundle)}@${bundle.pr.headSha}`}
        bundle={bundle}
        answerStore={store}
        {...(viewedSync ? { viewedSync } : {})}
        {...(githubSync ? { githubSync } : {})}
        theme={theme}
        actions={
          <>
            <ThemeToggle theme={theme} onChange={changeTheme} />
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setQuery("");
              }}
              title={fromServer ? "Your PRs" : "Open another review"}
              aria-label={fromServer ? "Your PRs" : "Open another review"}
              className={iconButton}
            >
              {fromServer ? (
                <LayoutList className="size-4" aria-hidden />
              ) : (
                <FolderOpen className="size-4" aria-hidden />
              )}
            </button>
          </>
        }
      />
    );
  }

  const error = result && !result.ok ? result.error : null;
  const screen = { theme, onThemeChange: changeTheme };
  // An empty page in the chosen theme while the host is asked.
  if (reviews === undefined) return <div data-theme={theme} className="or-root h-full" />;
  if (reviews === "locked") return <Locked {...screen} />;
  if (reviews === null) return <Welcome {...screen} error={error} onLoaded={open} />;
  return <Dashboard {...screen} reviews={reviews} error={error} onLoaded={open} />;
}
