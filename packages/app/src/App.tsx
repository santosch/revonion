import {
  answersStorageKey,
  loadDiffMode,
  loadDiffOptions,
  localStorageAnswerStore,
  Revonion,
  ReviewSkeleton,
  saveDiffMode,
  saveDiffOptions,
  type DiffMode,
  type DiffOptions,
} from "@revonion/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { openLinksInBrowser } from "@santosch/localapp/browser";
import { browserLocation, pushQuery, replaceQuery } from "./history";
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
import { useGenerationSettings } from "./settings/generation";
import { useUpdates } from "./settings/updates";
import { IN_A_REVIEW, type SettingsSection } from "./settings/sections";
import { SettingsDialog } from "./settings/SettingsDialog";
import { useNewRound } from "./useNewRound";
import { Welcome } from "./screens/Welcome";
import { loadTheme, saveTheme, type Theme } from "./theme";
import { ThemeToggle } from "./ThemeToggle";
import { UpdateButton } from "./UpdateButton";

/** Reads ?demo, ?bundle=<url> or ?review=<owner/repo/number> so a review can be linked to. */
function initialRequest() {
  const params = new URLSearchParams(window.location.search);
  if (params.has("demo")) return loadDemo;
  const url = params.get("bundle");
  if (url) return () => loadUrl(url);
  const pr = parsePrParam(params.get("review") ?? "");
  return pr ? () => loadReview(pr) : null;
}

/** The query that names a loaded review in the address. */
function queryOf(loaded: LoadResult): string {
  if (!loaded.ok) return "";
  if (loaded.kind === "service") return `?review=${prParam(loaded.bundle.pr)}`;
  if (loaded.kind === "demo") return "?demo";
  return `?bundle=${encodeURIComponent(loaded.source)}`;
}

/** Whether the address names the review that's shown (then only its page can differ). */
function named(loaded: LoadResult | null): boolean {
  if (!loaded?.ok) return false;
  const params = new URLSearchParams(window.location.search);
  if (loaded.kind === "service") return params.get("review") === prParam(loaded.bundle.pr);
  if (loaded.kind === "demo") return params.has("demo");
  return params.get("bundle") === loaded.source;
}

export function App() {
  const [result, setResult] = useState<LoadResult | null>(null);
  const [loading, setLoading] = useState(() => initialRequest() !== null);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  // From a review, only what makes sense there; from elsewhere, everything.
  const [settingsOnly, setSettingsOnly] = useState<SettingsSection[] | undefined>();
  const openSettings = (section: SettingsSection, only?: SettingsSection[]) => {
    setSettingsOnly(only);
    setSettings(section);
  };
  // The diff view, in the settings (the review's d asks for a change too); remembered in this browser.
  const [diffMode, setDiffMode] = useState<DiffMode>(loadDiffMode);
  const changeDiffMode = (mode: DiffMode) => {
    setDiffMode(mode);
    saveDiffMode(mode);
  };
  const [diffOptions, setDiffOptions] = useState<DiffOptions>(loadDiffOptions);
  const changeDiffOptions = (options: DiffOptions) => {
    setDiffOptions(options);
    saveDiffOptions(options);
  };
  const generation = useGenerationSettings();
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

  // Back and forward in the browser: to the list of PRs, or to another review. Moving between the
  // pages of the review shown is the review's own (see browserLocation).
  const shown = useRef(result);
  useEffect(() => {
    shown.current = result;
  }, [result]);
  useEffect(() => {
    let latest = 0;
    const moved = () => {
      const request = initialRequest();
      const ask = ++latest;
      if (!request) {
        setResult(null);
        return;
      }
      if (named(shown.current)) return;
      setLoading(true);
      void request().then((loaded) => {
        if (ask !== latest) return;
        setResult(loaded);
        setLoading(false);
      });
    };
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, []);

  const bundle = result?.ok ? result.bundle : null;
  const fromServer = result?.ok === true && result.kind === "service";
  // A new round for the commits since, made on the server and opened here when it's done.
  const newRound = useNewRound(bundle && fromServer ? bundle.pr : null, generation, (loaded) => open(loaded));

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
  // In the app's window, links to other sites open in the default browser, not a tab of the window's.
  useEffect(() => (onServer ? openLinksInBrowser() : undefined), [onServer]);
  const updates = useUpdates(onServer);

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

  // Opening a review is an entry in the browser's history: back leads to where it was opened from.
  const open = (loaded: LoadResult) => {
    setResult(loaded);
    if (loaded.ok) pushQuery(queryOf(loaded));
    else replaceQuery("");
  };

  // The logo in a review: the list of PRs, or (on a static host) the start to open another review.
  const home = {
    label: fromServer ? "Your PRs" : "Open another review",
    onClick: () => {
      setResult(null);
      pushQuery("");
    },
  };

  const changeTheme = (next: Theme) => {
    setTheme(next);
    saveTheme(next);
  };

  // The settings, over whatever screen is shown, when the app runs on `revonion serve`.
  const settingsDialog = (
    <SettingsDialog
      section={settings}
      onSection={setSettings}
      only={settingsOnly}
      theme={theme}
      onTheme={changeTheme}
      diffMode={diffMode}
      onDiffMode={changeDiffMode}
      diffOptions={diffOptions}
      onDiffOptions={changeDiffOptions}
      generation={generation}
      {...(onServer ? { updates } : {})}
    />
  );

  if (loading) return <ReviewSkeleton theme={theme} />;

  if (bundle && store) {
    return (
      <>
        <Revonion
          key={`${answersStorageKey(bundle)}@${bundle.pr.headSha}`}
          bundle={bundle}
          answerStore={store}
          {...(viewedSync ? { viewedSync } : {})}
          {...(githubSync ? { githubSync } : {})}
          {...(newRound ? { newRound } : {})}
          theme={theme}
          {...(fromServer
            ? {
                diffMode,
                onDiffModeChange: changeDiffMode,
                diffOptions,
                onDiffOptionsChange: changeDiffOptions,
                onOpenSettings: (pane: SettingsSection) => openSettings(pane, IN_A_REVIEW),
              }
            : {})}
          actions={
            <>
              {fromServer ? (
                <UpdateButton updates={updates} onOpen={() => openSettings("updates")} />
              ) : (
                <ThemeToggle theme={theme} onChange={changeTheme} />
              )}
            </>
          }
          location={browserLocation}
          home={home}
        />
        {fromServer && settingsDialog}
      </>
    );
  }

  const error = result && !result.ok ? result.error : null;
  const screen = { theme, onThemeChange: changeTheme };
  // An empty page in the chosen theme while the host is asked.
  if (reviews === undefined) return <div data-theme={theme} className="rv-root h-full" />;
  if (reviews === "locked") return <Locked {...screen} />;
  if (reviews === null) return <Welcome {...screen} error={error} onLoaded={open} />;
  return (
    <>
      <Dashboard
        theme={theme}
        reviews={reviews}
        error={error}
        onLoaded={open}
        settings={generation}
        onSettings={(section) => openSettings(section)}
        updates={updates}
      />
      {settingsDialog}
    </>
  );
}
