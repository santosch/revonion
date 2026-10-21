import { parseBundle } from "@onion-review/schema";
import { answersStorageKey, localStorageAnswerStore, OnionReview } from "@onion-review/ui";
import "@onion-review/ui/style.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";

// The viewer reads the bundle that was injected into this very file (see inject.ts).

function Message({ title, detail }: { title: string; detail: string }) {
  return (
    <div data-theme="system" className="or-root" style={{ padding: 32, height: "100%" }}>
      <h1 style={{ fontSize: 20, fontWeight: 600, marginBottom: 8 }}>{title}</h1>
      <pre style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{detail}</pre>
    </div>
  );
}

function render() {
  const raw = document.getElementById("onion-review-bundle")?.textContent?.trim() ?? "";
  // Until a bundle is injected, the element holds a placeholder rather than a JSON object.
  if (!raw.startsWith("{")) {
    return (
      <Message
        title="No review in this file"
        detail="This is the empty viewer. Generate a review with the onion-review CLI."
      />
    );
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return <Message title="This review can't be read" detail="The embedded review is not valid JSON." />;
  }
  const parsed = parseBundle(data);
  if (!parsed.ok) return <Message title="This review can't be read" detail={parsed.error} />;
  const bundle = parsed.value;
  return <OnionReview bundle={bundle} answerStore={localStorageAnswerStore(answersStorageKey(bundle))} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode>{render()}</StrictMode>);
