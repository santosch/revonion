// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDraftText } from "../src/primitives/useDraftText";

// A field that holds its text while it is typed and hands it on after a pause, when it's left and
// when it goes away; what the review keeps from elsewhere replaces it.

declare global {
  // oxlint-disable-next-line no-var -- how React finds out it runs in tests
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let renders = 0;
let field: ReturnType<typeof useDraftText>;

function Field({ value, commit }: { value: string; commit: (text: string) => void }) {
  renders++;
  field = useDraftText(value, commit, 300);
  return null;
}

/** Runs a step and lets React finish what it set off. */
const step = (run: () => unknown) =>
  act(async () => {
    run();
  });
const show = (node: ReactNode) => step(() => root.render(node));

beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(document.createElement("div"));
  renders = 0;
});
afterEach(async () => {
  await step(() => root.unmount());
  vi.useRealTimers();
});

describe("useDraftText", () => {
  it("hands the text on once typing pauses, not per keystroke", async () => {
    const commit = vi.fn();
    await show(<Field value="" commit={commit} />);
    await step(() => field.change("a"));
    await step(() => field.change("ab"));
    await step(() => vi.advanceTimersByTime(299));
    expect(commit).not.toHaveBeenCalled();
    expect(field.text).toBe("ab");
    await step(() => vi.advanceTimersByTime(1));
    expect(commit).toHaveBeenCalledExactlyOnceWith("ab");
  });

  it("hands the text on at once when flushed, and not again after", async () => {
    const commit = vi.fn();
    await show(<Field value="" commit={commit} />);
    await step(() => field.change("now"));
    await step(() => field.flush());
    expect(commit).toHaveBeenCalledExactlyOnceWith("now");
    await step(() => vi.advanceTimersByTime(1000));
    await step(() => field.flush());
    expect(commit).toHaveBeenCalledOnce();
  });

  it("hands the text on when it goes away mid-pause, and when the page is left", async () => {
    const commit = vi.fn();
    await show(<Field value="" commit={commit} />);
    await step(() => field.change("leaving"));
    await step(() => window.dispatchEvent(new Event("pagehide")));
    expect(commit).toHaveBeenLastCalledWith("leaving");
    await step(() => field.change("gone"));
    await step(() => root.unmount());
    expect(commit).toHaveBeenLastCalledWith("gone");
    root = createRoot(document.createElement("div"));
  });

  it("takes a new value from outside, but not its own text coming back", async () => {
    const commit = vi.fn();
    await show(<Field value="" commit={commit} />);
    await step(() => field.change("mine"));
    await step(() => field.flush());
    // The review keeps it and passes it back down: the field keeps what's typed since.
    await step(() => field.change("mine, more"));
    await show(<Field value="mine" commit={commit} />);
    expect(field.text).toBe("mine, more");
    // Another front end (or a submit that clears it) changes it: the field shows that.
    await show(<Field value="" commit={commit} />);
    expect(field.text).toBe("");
  });

  it("renders the field alone per keystroke, with the same functions", async () => {
    await show(<Field value="" commit={vi.fn()} />);
    const { change, flush } = field;
    const before = renders;
    await step(() => field.change("x"));
    expect(renders - before).toBe(1);
    expect(field.change).toBe(change);
    expect(field.flush).toBe(flush);
  });
});
