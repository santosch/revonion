import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionNeeded, currentToasts, dismissToast, showToast, toastError } from "../src/model/toasts";

const titles = () => currentToasts().map((t) => t.title);

describe("toasts", () => {
  afterEach(() => {
    vi.useRealTimers();
    for (const toast of currentToasts()) dismissToast(toast.id);
  });

  it("replace the message of their id, and go after a while unless they're errors", () => {
    vi.useFakeTimers();
    showToast({ id: "a", tone: "done", title: "Round 2 is made" });
    showToast({ id: "a", tone: "done", title: "Round 2 is ready" });
    showToast({ tone: "error", title: "The review wasn't submitted", text: "GitHub answered 502." });
    expect(titles()).toEqual(["Round 2 is ready", "The review wasn't submitted"]);
    vi.advanceTimersByTime(10_000);
    expect(titles()).toEqual(["The review wasn't submitted"]);
  });

  it("say an error the reviewer must act on once, under its own title, whatever failed because of it", () => {
    const restarted = new ActionNeeded("Revonion was restarted", "Open Revonion again from your start menu.");
    toastError(restarted, "Your reply didn't reach GitHub");
    toastError(restarted, "Your comments aren't reaching GitHub");
    toastError(new Error("GitHub answered 502."), "The review wasn't submitted");
    expect(currentToasts().map((t) => [t.title, t.text])).toEqual([
      ["Revonion was restarted", "Open Revonion again from your start menu."],
      ["The review wasn't submitted", "GitHub answered 502."],
    ]);
  });
});
