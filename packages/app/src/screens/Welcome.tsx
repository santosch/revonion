import { useRef, useState, type DragEvent } from "react";
import { AppHeader } from "../AppHeader";
import { loadDemo, loadFile, loadUrl, type LoadResult } from "../load-bundle";
import { button, errorBox, textInput } from "../styles";
import type { Theme } from "../theme";

const LAYERS = [
  ["Big picture", "Why the PR exists, and whether we should build it like this."],
  ["Architecture", "The shape of the change, and the patterns others will copy."],
  ["Details", "Risky code, atypical code and the evidence. Nothing else."],
] as const;

interface Props {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  error: string | null;
  onLoaded: (result: LoadResult) => void;
}

/** The app on a static host: drop a bundle, pick one, load one from a URL, or try the demo. */
export function Welcome({ theme, onThemeChange, error, onLoaded }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");

  const run = (load: Promise<LoadResult>) => {
    setBusy(true);
    void load.then((result) => {
      setBusy(false);
      onLoaded(result);
    });
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) run(loadFile(file));
  };

  return (
    <div data-theme={theme} className="or-root flex h-full flex-col">
      <AppHeader theme={theme} onThemeChange={onThemeChange} />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-12 px-6 pt-14 pb-20">
          <section className="space-y-4">
            <h1 className="text-[32px] leading-tight font-semibold tracking-tight">
              Review the PR, not the wall of code.
            </h1>
            <p className="text-[15px] leading-relaxed text-(--orv-muted)">
              onion-review walks you through a pull request from the outside in, one decision at a time, and only asks
              what a human needs to decide.
            </p>
            <ol className="space-y-2 pt-2">
              {LAYERS.map(([title, text], i) => (
                <li key={title} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-(--orv-accent-soft) text-xs font-semibold text-(--orv-accent)">
                    {i + 1}
                  </span>
                  <p>
                    <span className="font-medium">{title}.</span> <span className="text-(--orv-muted)">{text}</span>
                  </p>
                </li>
              ))}
            </ol>
          </section>

          {error && <pre className={errorBox}>{error}</pre>}

          <section className="space-y-6">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`space-y-4 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                dragging ? "border-(--orv-accent) bg-(--orv-accent-soft)" : "border-(--orv-line-strong)"
              }`}
            >
              <p className="font-medium">Drop a review bundle here</p>
              <p className="text-[13px] text-(--orv-muted)">
                The <code className="font-mono">review.json</code> that{" "}
                <code className="font-mono">onion-review generate</code> writes.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" disabled={busy} onClick={() => run(loadDemo())} className={button("primary")}>
                  Try the demo review
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => input.current?.click()}
                  className={button("secondary")}
                >
                  Choose a file…
                </button>
              </div>
              <input
                ref={input}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) run(loadFile(file));
                  event.target.value = "";
                }}
              />
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (url.trim()) run(loadUrl(url.trim()));
              }}
              className="flex gap-2"
            >
              <input
                type="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="…or load a bundle from a URL"
                aria-label="Bundle URL"
                className={textInput}
              />
              <button type="submit" disabled={busy} className={button("secondary")}>
                Load
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}
