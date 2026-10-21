import { answersStorageKey, localStorageAnswerStore, OnionReview, ReviewSkeleton } from "@onion-review/ui";
import { FolderOpen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { loadDemo, loadUrl, type LoadResult } from "./load-bundle";
import { StartScreen } from "./StartScreen";
import { loadTheme, saveTheme, type Theme } from "./theme";
import { ThemeToggle } from "./ThemeToggle";

/** Reads ?demo or ?bundle=<url> so a review can be linked to. */
function initialRequest(): { kind: "demo" } | { kind: "url"; url: string } | null {
  const params = new URLSearchParams(window.location.search);
  if (params.has("demo")) return { kind: "demo" };
  const url = params.get("bundle");
  return url ? { kind: "url", url } : null;
}

function setQuery(query: string) {
  window.history.replaceState(null, "", `${window.location.pathname}${query}`);
}

export function App() {
  const [result, setResult] = useState<LoadResult | null>(null);
  const [loading, setLoading] = useState(() => initialRequest() !== null);
  const [theme, setTheme] = useState<Theme>(loadTheme);

  useEffect(() => {
    const request = initialRequest();
    if (!request) return;
    let cancelled = false;
    void (request.kind === "demo" ? loadDemo() : loadUrl(request.url)).then((loaded) => {
      if (cancelled) return;
      setResult(loaded);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const bundle = result?.ok ? result.bundle : null;
  const store = useMemo(() => (bundle ? localStorageAnswerStore(answersStorageKey(bundle)) : null), [bundle]);

  const open = (loaded: LoadResult) => {
    setResult(loaded);
    if (loaded.ok && loaded.source === "demo") setQuery("?demo");
    else if (loaded.ok && /^https?:/.test(loaded.source)) setQuery(`?bundle=${encodeURIComponent(loaded.source)}`);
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
      onLoaded={open}
    />
  );
}
