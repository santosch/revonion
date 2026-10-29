import { answersStorageKey, localStorageAnswerStore, OnionReview, ReviewSkeleton } from "@onion-review/ui";
import { FolderOpen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { loadDemo, loadUrl, type LoadResult } from "./load-bundle";
import {
  listReviews,
  loadReview,
  parsePrParam,
  prParam,
  serverAnswerStore,
  serverViewedSync,
  type ReviewSummary,
} from "./service";
import { StartScreen } from "./StartScreen";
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
  // The reviews on this machine when the app runs on `onion-review serve`; null on a static host.
  const [reviews, setReviews] = useState<ReviewSummary[] | "locked" | null>(null);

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

  // The list is read again whenever the start screen shows, so new rounds appear.
  useEffect(() => {
    if (bundle) return;
    let cancelled = false;
    void listReviews().then((list) => {
      if (!cancelled) setReviews(list);
    });
    return () => {
      cancelled = true;
    };
  }, [bundle]);

  // Reviews from the server keep their answers there and sync viewed files with GitHub; others
  // keep answers in this browser.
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
      <OnionReview
        key={`${answersStorageKey(bundle)}@${bundle.pr.headSha}`}
        bundle={bundle}
        answerStore={store}
        {...(viewedSync ? { viewedSync } : {})}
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
              title="Open another review"
              aria-label="Open another review"
              className="flex size-7 items-center justify-center rounded-md text-(--orv-muted) hover:bg-(--orv-sunken) hover:text-(--orv-fg)"
            >
              <FolderOpen className="size-4" aria-hidden />
            </button>
          </>
        }
      />
    );
  }

  return (
    <StartScreen
      theme={theme}
      onThemeChange={changeTheme}
      error={result && !result.ok ? result.error : null}
      reviews={reviews}
      onLoaded={open}
    />
  );
}
