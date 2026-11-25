import type { HistoryEntry } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { commitsAfter, reviewerTiles, standing } from "../src/model/history";

const person = (login: string) => ({ login, avatarUrl: "" });
const commit = (oid: string, at: string, login = "dev"): HistoryEntry => ({
  kind: "commit",
  oid,
  at,
  author: person(login),
  headline: `Commit ${oid}`,
  url: `https://github.com/${oid}`,
});
const review = (
  id: string,
  at: string,
  verdict: Extract<HistoryEntry, { kind: "review" }>["verdict"],
  on: string,
  mine = false,
  login = mine ? "me" : "other"
): HistoryEntry => ({
  kind: "review",
  id,
  author: person(login),
  mine,
  verdict,
  at,
  url: `https://github.com/${id}`,
  commit: on,
  comments: 2,
  body: id === "r1" ? "Please split the migration." : "",
});

const history: HistoryEntry[] = [
  commit("c1", "2026-11-20T10:00:00Z", "dev"),
  commit("c2", "2026-11-20T11:00:00Z", "bot"),
  { kind: "requested", at: "2026-11-20T11:05:00Z", by: person("dev"), reviewer: person("me") },
  { kind: "requested", at: "2026-11-20T11:05:00Z", by: person("dev"), reviewer: { team: "core" } },
  review("r1", "2026-11-20T12:00:00Z", "CHANGES_REQUESTED", "c2"),
  commit("c3", "2026-11-21T09:00:00Z"),
  review("r2", "2026-11-21T10:00:00Z", "APPROVED", "c3", true),
  review("r3", "2026-11-21T10:30:00Z", "COMMENTED", "c3", true),
  commit("c4", "2026-11-22T09:00:00Z"),
  commit("c5", "2026-11-22T10:00:00Z"),
];

describe("where the reviewer stands", () => {
  it("is their latest verdict, not a later review with comments only, and counts the commits since", () => {
    expect(standing(history, "c3")).toEqual({
      verdict: "APPROVED",
      at: "2026-11-21T10:00:00Z",
      url: "https://github.com/r2",
      commitsSince: 2,
      onReviewed: true,
    });
    expect(standing(history, "c5")?.onReviewed).toBe(false);
  });

  it("is nowhere before they reviewed", () => {
    expect(standing(history.slice(0, 6), "c3")).toBeNull();
  });
});

describe("the reviewers", () => {
  const now = { author: "dev", viewer: person("me") };
  const tiles = (entries: HistoryEntry[], more: Partial<Parameters<typeof reviewerTiles>[1]> = {}) =>
    reviewerTiles(entries, { ...now, ...more }).map((t) => ({
      key: t.key,
      verdict: t.verdict,
      since: t.review?.commitsSince ?? null,
      asked: t.asked !== null,
    }));

  it("are one each, newest review first, with the review that counts and the commits since; then those still asked", () => {
    expect(tiles(history)).toEqual([
      { key: "me", verdict: "APPROVED", since: 2, asked: false },
      { key: "other", verdict: "CHANGES_REQUESTED", since: 3, asked: false },
      { key: "team:core", verdict: null, since: null, asked: true },
    ]);
    expect(reviewerTiles(history, now)[1]?.review?.body).toBe("Please split the migration.");
  });

  it("are asked again when a request came after their review, or as GitHub lists the PR now", () => {
    const again: HistoryEntry = {
      kind: "requested",
      at: "2026-11-22T11:00:00Z",
      by: person("dev"),
      reviewer: person("other"),
    };
    expect(tiles([...history, again]).find((t) => t.key === "other")).toMatchObject({
      verdict: "CHANGES_REQUESTED",
      asked: true,
    });
    // GitHub's list wins: the team's request was taken back, someone else's is new.
    expect(tiles(history, { reviewers: [{ who: person("new"), state: "requested" }] }).map((t) => t.key)).toEqual([
      "me",
      "other",
      "new",
    ]);
  });

  it("show the signed-in user asked, though GitHub's list leaves them out", () => {
    const reviewers = [{ who: person("other"), state: "changes-requested" as const }];
    // Asked, not reviewed yet.
    const before = history.slice(0, 5);
    expect(tiles(before, { reviewers }).find((t) => t.key === "me")).toMatchObject({ verdict: null, asked: true });
    // Asked again after reviewing.
    expect(tiles(history, { reviewers, requestedAt: "2026-11-22T11:00:00Z" })[0]).toMatchObject({
      key: "me",
      asked: true,
    });
    expect(tiles(history, { reviewers })[0]).toMatchObject({ key: "me", asked: false });
  });

  it("keep those whose review is older than the history, as GitHub lists them", () => {
    const reviewers = [
      { who: person("other"), state: "changes-requested" as const },
      { who: person("early"), state: "approved" as const },
    ];
    expect(tiles(history, { reviewers }).map((t) => [t.key, t.verdict, t.since])).toEqual([
      ["me", "APPROVED", 2],
      ["other", "CHANGES_REQUESTED", 3],
      ["early", "APPROVED", null],
    ]);
  });

  it("leave out the PR's author, who answers in reviews too", () => {
    const reply = review("r9", "2026-11-22T12:00:00Z", "COMMENTED", "c5", false, "dev");
    expect(tiles([...history, reply]).map((t) => t.key)).not.toContain("dev");
  });
});

describe("commits after the one reviewed here", () => {
  it("are counted, and none when it isn't in the history", () => {
    expect(commitsAfter(history, "c3")).toBe(2);
    expect(commitsAfter(history, "c5")).toBe(0);
    expect(commitsAfter(history, "gone")).toBe(0);
  });
});
