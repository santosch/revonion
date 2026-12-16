import type { GitHubReview } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { NO_WRITES, stillOwn, submittedReview, withOwnWrites, type OwnWrites } from "../src/model/own-writes";

// What was written here shows at once, and stays until a read of GitHub has it.

const viewer = { login: "me", avatarUrl: "" };
const read: GitHubReview = { viewer, pending: null, threads: [], conversation: [], history: [] };

const submitted = (body: string, event: "COMMENT" | "APPROVE" = "APPROVE") =>
  submittedReview({
    id: "PRR_1",
    url: "https://github.com/acme/shop/pull/1#pullrequestreview-1",
    event,
    body,
    viewer,
    commit: "abc",
    comments: 2,
    at: new Date("2026-12-16T10:00:00Z"),
  });

describe("a review just submitted", () => {
  it("shows in the conversation and the history before GitHub's read has it", () => {
    const { post, entry } = submitted("Looks good.");
    const own: OwnWrites = { ...NO_WRITES, posts: [post!], reviews: [entry] };
    const shown = withOwnWrites(read, own);
    expect(shown.conversation).toMatchObject([
      { kind: "review", body: "Looks good.", mine: true, verdict: "APPROVED" },
    ]);
    expect(shown.history).toMatchObject([{ kind: "review", id: "PRR_1", verdict: "APPROVED", comments: 2 }]);
  });

  it("isn't in the conversation when it only carried comments on code, as GitHub shows it", () => {
    expect(submitted("", "COMMENT").post).toBeNull();
    expect(submitted("", "APPROVE").post).not.toBeNull();
  });

  it("shows once, and is GitHub's own once a read has it", () => {
    const { post, entry } = submitted("Looks good.");
    const own: OwnWrites = { ...NO_WRITES, posts: [post!], reviews: [entry] };
    const fresh: GitHubReview = {
      ...read,
      conversation: [{ ...post!, id: "PRR_1", createdAt: "2026-12-16T10:00:01Z" }],
      history: [{ ...entry, at: "2026-12-16T10:00:01Z" }],
    };
    expect(withOwnWrites(fresh, own).conversation).toHaveLength(1);
    expect(withOwnWrites(fresh, own).history).toHaveLength(1);
    const left = stillOwn(own, fresh);
    expect(left.posts).toEqual([]);
    expect(left.reviews).toEqual([]);
    // A read that doesn't have it yet keeps it.
    expect(stillOwn(own, read)).toEqual(own);
  });
});

describe("a review's text changed here", () => {
  const { post, entry } = submitted("Looks good.");
  const fresh: GitHubReview = { ...read, conversation: [{ ...post!, id: "PRR_1" }], history: [entry] };
  const own: OwnWrites = { ...NO_WRITES, edits: new Map([["PRR_1", "Looks good, one nit."]]) };

  it("shows in the conversation and the history at once", () => {
    const shown = withOwnWrites(fresh, own);
    expect(shown.conversation?.[0]?.body).toBe("Looks good, one nit.");
    expect(shown.history?.[0]).toMatchObject({ kind: "review", body: "Looks good, one nit." });
  });

  it("is left to GitHub once a read has the new text", () => {
    expect(stillOwn(own, fresh).edits.size).toBe(1);
    const caughtUp: GitHubReview = {
      ...fresh,
      conversation: [{ ...post!, id: "PRR_1", body: "Looks good, one nit." }],
      history: [{ ...entry, body: "Looks good, one nit." }],
    };
    expect(stillOwn(own, caughtUp).edits.size).toBe(0);
  });
});

describe("a comment on the PR changed here", () => {
  it("shows its new text at once, until a read has it", () => {
    const comment = {
      kind: "comment" as const,
      id: "IC_1",
      author: { ...viewer, bot: false },
      body: "Thanks!",
      createdAt: "2026-12-16T09:00:00Z",
      url: "https://github.com/acme/shop/pull/1#issuecomment-1",
      mine: true,
    };
    const own: OwnWrites = { ...NO_WRITES, edits: new Map([["IC_1", "Thanks, a lot!"]]) };
    const fresh: GitHubReview = { ...read, conversation: [comment] };
    expect(withOwnWrites(fresh, own).conversation?.[0]?.body).toBe("Thanks, a lot!");
    expect(stillOwn(own, fresh).edits.size).toBe(1);
    expect(stillOwn(own, { ...fresh, conversation: [{ ...comment, body: "Thanks, a lot!" }] }).edits.size).toBe(0);
  });
});
