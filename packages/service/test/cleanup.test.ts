import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GraphqlResponseError } from "@octokit/graphql";
import { parseBundle, type PrRef, type ReviewBundle } from "@revonion/schema";
import { demoBundle } from "@revonion/ui/demo";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { githubPrStates, keepDays, removeDoneReviews, type PrState } from "../src/cleanup.ts";
import { Reviews } from "../src/reviews.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-11-19T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

function reviewOf(number: number): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return { ...parsed.value, pr: { ...parsed.value.pr, number } };
}

describe("cleaning up old reviews", () => {
  let dir: string;
  let reviews: Reviews;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "revonion-cleanup-"));
    reviews = new Reviews(dir);
    for (const number of [1, 2, 3, 4, 5, 6]) await reviews.state.save(reviewOf(number));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("removes the reviews of PRs done longer than the days kept, and nothing that may still be in use", async () => {
    const states: Record<number, PrState> = {
      1: { open: true, closedAt: null },
      2: { open: false, closedAt: ago(10) }, // merged long ago: goes
      3: { open: false, closedAt: ago(3) }, // closed recently: stays
      4: { open: false, closedAt: ago(30) }, // opened in the app an hour ago: stays
      5: { open: false, closedAt: ago(30) }, // being generated: stays
      // 6: GitHub doesn't know it (deleted, or out of reach): stays
    };
    const asked: PrRef[][] = [];
    const removed = await removeDoneReviews({
      reviews,
      keepDays: 7,
      now: () => NOW,
      states: async (prs) => {
        asked.push(prs);
        return new Map(
          prs.flatMap((pr) => (states[pr.number] ? [[`${pr.owner}/${pr.repo}#${pr.number}`, states[pr.number]!]] : []))
        );
      },
      lastUsed: (pr) => (pr.number === 4 ? NOW - 60 * 60 * 1000 : undefined),
      generating: (pr) => pr.number === 5,
    });
    expect(removed.map((pr) => pr.number)).toEqual([2]);
    expect(asked[0]!.map((pr) => pr.number).toSorted()).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await reviews.list()).map((r) => r.pr.number).toSorted()).toEqual([1, 3, 4, 5, 6]);
  });
});

describe("the days a done PR's review is kept", () => {
  it("are 7 unless REVONION_KEEP_DAYS says otherwise; never keeps everything", () => {
    expect(keepDays({})).toBe(7);
    expect(keepDays({ REVONION_KEEP_DAYS: "30" })).toBe(30);
    expect(keepDays({ REVONION_KEEP_DAYS: "never" })).toBeNull();
    expect(() => keepDays({ REVONION_KEEP_DAYS: "soon" })).toThrow("REVONION_KEEP_DAYS");
  });
});

describe("PRs' states on GitHub", () => {
  it("are asked in one request with a part per PR, and a PR GitHub doesn't know is left out", async () => {
    const sent: { query: string; variables: Record<string, unknown> }[] = [];
    const client = Object.assign(async () => ({}), {
      defaults: () => async (query: string, variables: Record<string, unknown>) => {
        sent.push({ query, variables });
        return {
          p0: { pullRequest: { state: "MERGED", closedAt: "2026-11-01T00:00:00Z" } },
          p1: { pullRequest: { state: "OPEN", closedAt: null } },
          p2: null,
        };
      },
    });
    const states = await githubPrStates(
      "t",
      client as never
    )([
      { owner: "acme", repo: "shop", number: 1 },
      { owner: "acme", repo: "shop", number: 2 },
      { owner: "gone", repo: "repo", number: 3 },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.variables).toMatchObject({ o0: "acme", r0: "shop", n0: 1, n2: 3 });
    expect([...states]).toEqual([
      ["acme/shop#1", { open: false, closedAt: "2026-11-01T00:00:00Z" }],
      ["acme/shop#2", { open: true, closedAt: null }],
    ]);
  });

  it("still answers for the PRs GitHub found when a repository can't be read", async () => {
    // What @octokit/graphql throws for an answer with errors: the data it got comes along.
    const client = Object.assign(async () => ({}), {
      defaults: () => async () => {
        throw new GraphqlResponseError({ method: "POST", url: "/graphql" }, {}, {
          data: { p0: { pullRequest: { state: "CLOSED", closedAt: "2026-11-01T00:00:00Z" } }, p1: null },
          errors: [{ type: "NOT_FOUND", message: "Could not resolve to a Repository", path: ["p1"] }],
        } as never);
      },
    });
    const states = await githubPrStates(
      "t",
      client as never
    )([
      { owner: "acme", repo: "shop", number: 1 },
      { owner: "gone", repo: "repo", number: 3 },
    ]);
    expect([...states]).toEqual([["acme/shop#1", { open: false, closedAt: "2026-11-01T00:00:00Z" }]]);
  });
});
