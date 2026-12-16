// @vitest-environment happy-dom
import type { GitHubThread } from "@revonion/schema";
import { MotionGlobalConfig } from "motion/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createStore } from "zustand";
import { GitHubThreadView } from "../src/code/GitHubThread";
import { ReviewContext, type ReviewContextValue } from "../src/state/context";
import type { GitHubStatus } from "../src/state/useGitHubReview";

// A resolved conversation folds into one line; open, it can be folded again the same way.

declare global {
  // oxlint-disable-next-line no-var -- how React finds out it runs in tests
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// The DOM here doesn't play animations; folding ends at once.
MotionGlobalConfig.skipAnimations = true;

const step = (run: () => unknown) =>
  act(async () => {
    run();
  });

const thread: GitHubThread = {
  id: "t1",
  path: "src/a.ts",
  at: { side: "new", startLine: 3, endLine: 3 },
  resolved: true,
  outdated: false,
  canReply: true,
  canResolve: true,
  comments: [
    {
      id: "c1",
      author: { login: "remy", avatarUrl: "" },
      body: "This runs under the caller's policy.",
      createdAt: "2026-12-14T10:00:00Z",
      url: "https://github.com/acme/shop/pull/1#discussion_r1",
      pending: false,
      mine: false,
    },
  ],
};

const nothing = () => Promise.resolve();
const github: GitHubStatus = {
  available: true,
  review: null,
  sending: false,
  error: null,
  canCommentOnPr: false,
  reply: nothing,
  resolve: nothing,
  deleteReply: nothing,
  submit: () => Promise.resolve(""),
  commentOnPr: nothing,
  canEdit: { review: false, comment: false },
  editPost: nothing,
};
// The conversation takes only GitHub's state from the review.
const review = createStore(() => ({ github }) as unknown as ReviewContextValue);

let root: Root;
let element: HTMLElement;
beforeEach(() => {
  element = document.createElement("div");
  root = createRoot(element);
});
afterEach(() => step(() => root.unmount()));

const toggle = () => element.querySelector<HTMLButtonElement>("button[aria-expanded]")!;

describe("a resolved conversation", () => {
  it("folds and unfolds with the same chevron, turned while it's open", async () => {
    await step(() =>
      root.render(
        <ReviewContext value={review}>
          <GitHubThreadView thread={thread} />
        </ReviewContext>
      )
    );
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().textContent).toContain("Resolved conversation");
    expect(toggle().querySelector("svg")?.getAttribute("class")).not.toContain("rotate-90");

    await step(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    // Open, the line says only what it is: the preview has gone.
    expect(toggle().textContent).toBe("Resolved conversation");
    expect(toggle().querySelector("svg")?.getAttribute("class")).toContain("rotate-90");
    expect(element.textContent).not.toMatch(/\bfold\b/i);
    expect(element.textContent).toContain("This runs under the caller's policy.");

    await step(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });
});
