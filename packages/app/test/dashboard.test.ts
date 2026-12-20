import type { Generation, PrListing, PrRef, ReviewSummary } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import {
  authorsOf,
  buildDashboard,
  greeting,
  matches,
  NO_FILTER,
  rowView,
  waiting,
  type DashboardRow,
} from "../src/dashboard";
import { ago } from "@revonion/ui";
import { parsePrLink } from "../src/local-server";

const listing = (number: number, headSha = "abc1234", patch: Partial<PrListing> = {}): PrListing => ({
  owner: "acme",
  repo: "shop",
  number,
  title: `PR ${number}`,
  url: `https://github.com/acme/shop/pull/${number}`,
  author: { login: "someone", avatarUrl: "" },
  isDraft: false,
  createdAt: "2026-11-02T10:00:00Z",
  updatedAt: "2026-11-03T10:00:00Z",
  headSha,
  changedFiles: 2,
  additions: 5,
  deletions: 1,
  mergeable: "mergeable",
  checks: null,
  reviewers: [],
  ...patch,
});

const viewer = { login: "me", avatarUrl: "" };

const review = (number: number): ReviewSummary => ({
  pr: {
    owner: "acme",
    repo: "shop",
    number,
    title: `PR ${number}`,
    url: `https://github.com/acme/shop/pull/${number}`,
    author: "someone",
    isDraft: false,
  },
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
      { viewer, reviewRequested: [listing(1), listing(2)], mine: [listing(2), listing(3)] },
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
      { viewer, reviewRequested: [listing(1, "def5678"), listing(2)], mine: [] },
      [review(1), review(2)],
      []
    );
    expect(reviewRequested.map((r) => r.newCommits)).toEqual([true, false]);
  });

  it("shows the other reviews' PRs as GitHub has them; a merged one gets no new round", () => {
    const { others } = buildDashboard(
      {
        viewer,
        reviewRequested: [],
        mine: [],
        others: [listing(8, "def5678"), listing(9, "def5678", { state: "merged" })],
      },
      [review(8), review(9)],
      []
    );
    expect(others.map((r) => [r.pr.number, r.listing?.title, r.newCommits])).toEqual([
      [8, "PR 8", true],
      [9, "PR 9", false],
    ]);
  });

  it("works without GitHub's lists", () => {
    expect(buildDashboard(null, [review(1)], [generation(2, "g", "running")]).others.map((r) => r.pr.number)).toEqual([
      1, 2,
    ]);
  });
});

describe("a row", () => {
  const row = (patch: Partial<DashboardRow>): DashboardRow => ({
    key: "acme/shop#1",
    pr: { owner: "acme", repo: "shop", number: 1 },
    newCommits: false,
    ...patch,
  });
  const failed = { ...generation(1, "g", "failed"), error: "No Claude Code." };

  it("offers to generate a PR without a review, and a new round once it has new commits", () => {
    expect(rowView(row({})).generate).toBe("generate");
    expect(rowView(row({ review: review(1) })).generate).toBeNull();
    expect(rowView(row({ review: review(1), newCommits: true })).generate).toBe("new-round");
  });

  it("shows a running generation, and a failed one until a newer review exists", () => {
    const running = generation(1, "g", "running");
    expect(rowView(row({ review: review(1), generation: running }))).toEqual({
      generation: running,
      generating: true,
      generate: null,
    });
    // The review (09:00) is older than the failed run (11:00): try again.
    expect(rowView(row({ review: review(1), generation: failed }))).toEqual({
      generation: failed,
      generating: false,
      generate: "retry",
    });
    const newer = { ...review(1), generatedAt: "2026-11-03T12:00:00.000+00:00" };
    expect(rowView(row({ review: newer, generation: failed })).generation).toBeNull();
  });
});

describe("filtering", () => {
  const dashboard = buildDashboard(
    {
      viewer,
      reviewRequested: [
        listing(1, "a", { title: "Invoice export", author: { login: "ann", avatarUrl: "" } }),
        listing(2, "b", { title: "Fix login", author: { login: "bob", avatarUrl: "" }, isDraft: true }),
      ],
      mine: [listing(3, "c", { title: "Invoice PDF", author: { login: "ann", avatarUrl: "" } })],
    },
    [review(9)],
    []
  );
  const all = [...dashboard.reviewRequested, ...dashboard.mine, ...dashboard.others];
  const shown = (filter: Partial<typeof NO_FILTER>) =>
    all.filter((row) => matches(row, { ...NO_FILTER, ...filter })).map((row) => row.pr.number);

  it("finds every word in the title, the place or the author", () => {
    expect(shown({ text: "invoice" })).toEqual([1, 3]);
    expect(shown({ text: "INVOICE pdf" })).toEqual([3]);
    expect(shown({ text: "shop#2" })).toEqual([2]);
    expect(shown({ text: "bob" })).toEqual([2]);
  });

  it("keeps one author's PRs, and ready ones or drafts", () => {
    expect(shown({ author: "ann" })).toEqual([1, 3]);
    expect(shown({ drafts: "drafts" })).toEqual([2]);
    expect(shown({ drafts: "ready" })).toEqual([1, 3, 9]);
  });

  it("offers the authors, the most frequent first", () => {
    expect(authorsOf(dashboard).map((p) => p.login)).toEqual(["ann", "bob"]);
  });
});

describe("the greeting", () => {
  it("fits the hour and uses the first name, else the login", () => {
    const at = (hour: number) => new Date(2026, 10, 3, hour);
    expect(greeting(at(8), { ...viewer, name: "Ann Smith" })).toBe("Good morning, Ann");
    expect(greeting(at(14), viewer)).toBe("Good afternoon, me");
    expect(greeting(at(23), undefined)).toBe("Good evening");
    expect(greeting(at(3), viewer)).toBe("Good evening, me");
  });

  it("counts the PRs that wait, and those whose review is up to date", () => {
    const dashboard = buildDashboard(
      { viewer, reviewRequested: [listing(1), listing(2, "new"), listing(3)], mine: [] },
      [review(1), review(2)],
      []
    );
    expect(waiting(dashboard)).toEqual({ requested: 3, prepared: 1 });
  });

  it("says how long ago something was", () => {
    const now = Date.parse("2026-11-03T12:00:00Z");
    expect(ago("2026-11-03T11:59:40Z", now)).toBe("just now");
    expect(ago("2026-11-03T09:00:00Z", now)).toMatch(/3/);
    expect(ago("2026-10-27T12:00:00Z", now)).toMatch(/wk|week/);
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

  it("matches that PR only, wherever it is", () => {
    const { reviewRequested, mine } = buildDashboard(
      { viewer, reviewRequested: [listing(1, "a", { title: "acme shop 12" })], mine: [listing(12)] },
      [],
      []
    );
    const rows = [...reviewRequested, ...mine];
    const shown = (text: string) => rows.filter((row) => matches(row, { ...NO_FILTER, text })).map((r) => r.pr.number);
    expect(shown("https://github.com/acme/shop/pull/12")).toEqual([12]);
    expect(shown("acme/shop#1")).toEqual([1]);
    // GitHub ignores the case of owner and repository.
    expect(shown("Acme/Shop#12")).toEqual([12]);
    // A link shows its PR whatever the author and draft filters say.
    const linked = (filter: Partial<typeof NO_FILTER>) =>
      rows.filter((row) => matches(row, { ...NO_FILTER, text: "acme/shop#1", ...filter })).map((r) => r.pr.number);
    expect(linked({ author: "nobody" })).toEqual([1]);
    expect(linked({ drafts: "drafts" })).toEqual([1]);
  });

  it("from GitHub is a section of its own, unless a list has it already", () => {
    const lists = { viewer, reviewRequested: [listing(1)], mine: [] };
    const found = (pr: PrListing, reviews: ReviewSummary[] = [], pasted: PrRef = pr) =>
      buildDashboard(lists, reviews, [], { pasted, listing: pr });
    expect(found(listing(7)).found.map((r) => [r.pr.number, r.listing?.title])).toEqual([[7, "PR 7"]]);
    // In a list already: shown there only.
    expect(found(listing(1)).found).toEqual([]);
    // A review on this machine: its row among the others gets GitHub's listing.
    const withReview = found(listing(9, "new"), [review(9)]);
    expect(withReview.found).toEqual([]);
    expect(withReview.others.map((r) => [r.pr.number, r.listing?.headSha, r.newCommits])).toEqual([[9, "new", true]]);
    // Pasted in another case: still the listed one.
    expect(found(listing(1), [], { owner: "ACME", repo: "Shop", number: 1 }).found).toEqual([]);
    // Pasted by the repository's old name: GitHub answers with the new one, shown here (no section
    // shows it by the old name).
    expect(found(listing(1), [], { owner: "acme", repo: "old-shop", number: 1 }).found.map((r) => r.key)).toEqual([
      "acme/shop#1",
    ]);
  });
});
