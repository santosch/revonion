import type { Generation, PrListing, ReviewSummary } from "@onion-review/schema";
import { describe, expect, it } from "vitest";
import { buildDashboard } from "../src/dashboard";
import { parsePrLink } from "../src/local-server";

const listing = (number: number, headSha = "abc1234"): PrListing => ({
  owner: "acme",
  repo: "shop",
  number,
  title: `PR ${number}`,
  url: `https://github.com/acme/shop/pull/${number}`,
  author: "someone",
  isDraft: false,
  updatedAt: "2026-11-03T10:00:00Z",
  headSha,
});

const review = (number: number): ReviewSummary => ({
  pr: { ...listing(number), title: `PR ${number}` },
  round: 1,
  headSha: "abc1234",
  generatedAt: "2026-11-03T09:00:00Z",
  groups: 3,
  questions: 4,
  answered: 1,
});

const generation = (number: number, id: string, state: Generation["state"]): Generation => ({
  id,
  pr: { owner: "acme", repo: "shop", number },
  runner: "local",
  ai: true,
  state,
  log: [],
  startedAt: "2026-11-03T11:00:00Z",
});

describe("the dashboard", () => {
  it("puts each PR in its section once, with its review and its latest generation", () => {
    const dashboard = buildDashboard(
      { reviewRequested: [listing(1), listing(2)], mine: [listing(2), listing(3)] },
      [review(1), review(9)],
      [generation(3, "new", "running"), generation(3, "old", "failed")]
    );
    expect(dashboard.reviewRequested.map((r) => [r.pr.number, r.review?.round])).toEqual([
      [1, 1],
      [2, undefined],
    ]);
    // #2 asks for your review and is yours: it shows once, in the first list.
    expect(dashboard.mine.map((r) => [r.pr.number, r.generation?.id])).toEqual([[3, "new"]]);
    // A review of a PR in neither list (e.g. merged) stays reachable.
    expect(dashboard.others.map((r) => r.pr.number)).toEqual([9]);
  });

  it("notices a PR with commits its review doesn't cover", () => {
    const { reviewRequested } = buildDashboard(
      { reviewRequested: [listing(1, "def5678"), listing(2)], mine: [] },
      [review(1), review(2)],
      []
    );
    expect(reviewRequested.map((r) => r.newCommits)).toEqual([true, false]);
  });

  it("works without GitHub's lists", () => {
    expect(buildDashboard(null, [review(1)], [generation(2, "g", "running")]).others.map((r) => r.pr.number)).toEqual([
      1, 2,
    ]);
  });
});

describe("a pasted PR", () => {
  it("is a link or owner/repo#number", () => {
    expect(parsePrLink("https://github.com/acme/shop/pull/482/files")).toEqual({
      owner: "acme",
      repo: "shop",
      number: 482,
    });
    expect(parsePrLink(" acme/shop#7 ")).toEqual({ owner: "acme", repo: "shop", number: 7 });
    expect(parsePrLink("not a PR")).toBeNull();
  });
});
