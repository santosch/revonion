import { answersStorageKey, localStorageAnswerStore, OnionReview } from "@onion-review/ui";
import { useEffect, useMemo, useState } from "react";
import { loadDemo, loadUrl, type LoadResult } from "./load-bundle";
import { StartScreen } from "./StartScreen";
import { loadTheme, nextTheme, saveTheme, type Theme } from "./theme";

const THEME_LABEL: Record<Theme, string> = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" };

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

  const cycleTheme = () => {
    const next = nextTheme(theme);
    setTheme(next);
    saveTheme(next);
  };

  return (
    <div data-theme={theme} className="or-root flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-3 whitespace-nowrap border-b border-(--orv-line) bg-(--orv-surface) px-4 text-[13px]">
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setQuery("");
          }}
          className="flex items-center gap-2 font-semibold"
        >
          <img src="/favicon.svg" alt="" className="size-5" />
          onion-review
        </button>
        {bundle && (
          <span className="hidden truncate text-(--orv-muted) sm:inline">
            {result?.ok && result.source !== "demo" ? result.source : "Demo review"}
          </span>
        )}
        <span className="ml-auto" />
        <button
          type="button"
          onClick={cycleTheme}
          className="rounded-md px-2 py-1 text-(--orv-muted) hover:bg-(--orv-sunken) hover:text-(--orv-fg)"
        >
          {THEME_LABEL[theme]}
        </button>
        {bundle && (
          <button
            type="button"
            onClick={() => {
              setResult(null);
              setQuery("");
            }}
            className="rounded-md border border-(--orv-line) px-2.5 py-1 hover:bg-(--orv-sunken)"
          >
            Open another<span className="hidden sm:inline"> review</span>
          </button>
        )}
      </header>
      <div className="min-h-0 flex-1">
        {bundle && store ? (
          <OnionReview
            key={`${answersStorageKey(bundle)}@${bundle.pr.headSha}`}
            bundle={bundle}
            answerStore={store}
            theme={theme}
          />
        ) : (
          <StartScreen loading={loading} error={result && !result.ok ? result.error : null} onLoaded={open} />
        )}
      </div>
    </div>
  );
}
