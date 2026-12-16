import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  parseBundle,
  SCHEMA_VERSION,
  type PrListing,
  type PrRef,
  type ReviewAnswers,
  type ReviewBundle,
} from "@revonion/schema";
import { demoBundle } from "@revonion/ui/demo";
import { GraphqlResponseError } from "@octokit/graphql";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { Generations, RoundCovered } from "../src/generations.ts";
import { RepoCache } from "../src/repo-cache.ts";
import { AnswersConflict, Reviews } from "../src/reviews.ts";
import { createReviewHandler, type ServerOptions } from "../src/server.ts";
import { githubPrFinder, reviewersOf } from "../src/prs.ts";
import { githubViewedFiles, viewedMutation, type ViewedFiles } from "../src/viewed.ts";

/** The server without its gate (the CLI runs it behind localapp's): the handler on a plain server. */
const createReviewServer = (options: ServerOptions) => createServer(createReviewHandler(options));

function demo(round = 1): ReviewBundle {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  return { ...parsed.value, round: { number: round } };
}

const answersFor = (bundle: ReviewBundle, patch: Partial<ReviewAnswers> = {}): ReviewAnswers => ({
  schemaVersion: SCHEMA_VERSION,
  pr: { owner: bundle.pr.owner, repo: bundle.pr.repo, number: bundle.pr.number },
  round: bundle.round.number,
  headSha: bundle.pr.headSha,
  revision: 0,
  answers: [
    {
      questionId: bundle.questions[0]!.id,
      optionId: bundle.questions[0]!.options[0]!.id,
      answeredAt: "2026-10-29T10:00:00.000Z",
    },
  ],
  groupVisits: [],
  lineComments: [],
  warnings: [],
  github: { comments: [], submitted: [] },
  ...patch,
});

describe("reviews kept on this machine", () => {
  let dir: string;
  let reviews: Reviews;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "revonion-reviews-"));
    reviews = new Reviews(dir);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("lists each PR's newest round with how far its review is", async () => {
    await reviews.state.save(demo(1));
    await reviews.state.save(demo(2));
    await reviews.saveAnswers(demo().pr, 2, answersFor(demo(2)));
    const [summary, ...rest] = await reviews.list();
    expect(rest).toEqual([]);
    expect(summary).toMatchObject({ pr: { owner: "acme", repo: "shop", number: 482 }, round: 2, answered: 1 });
    expect(summary!.questions).toBe(demo().questions.length);
  });

  it("keeps answers per round and refuses answers of another PR or round", async () => {
    const bundle = demo();
    await reviews.saveAnswers(bundle.pr, 1, answersFor(bundle));
    expect((await reviews.loadAnswers(bundle.pr, 1))?.answers).toHaveLength(1);
    expect(await reviews.loadAnswers(bundle.pr, 2)).toBeNull();
    await expect(reviews.saveAnswers(bundle.pr, 2, answersFor(bundle))).rejects.toThrow("another PR or round");
    await expect(reviews.saveAnswers(bundle.pr, 1, { nonsense: true })).rejects.toThrow();
  });

  it("takes a save only on top of the stored revision, so nobody overwrites answers they haven't seen", async () => {
    const bundle = demo();
    const first = await reviews.saveAnswers(bundle.pr, 1, answersFor(bundle));
    expect(first.revision).toBe(1);
    const second = await reviews.saveAnswers(bundle.pr, 1, { ...first, summary: "Looks good" });
    expect(second.revision).toBe(2);
    // A front end that still has revision 1 learns what's stored instead of overwriting it.
    const stale = reviews.saveAnswers(bundle.pr, 1, { ...first, summary: "Older words" });
    await expect(stale).rejects.toBeInstanceOf(AnswersConflict);
    await expect(stale).rejects.toMatchObject({ current: { revision: 2, summary: "Looks good" } });
    expect((await reviews.loadAnswers(bundle.pr, 1))?.summary).toBe("Looks good");
  });

  it("saves answers one at a time, whole: of saves on the same revision at once, one wins", async () => {
    const bundle = demo();
    const saves = Array.from({ length: 20 }, (_, i) =>
      reviews.saveAnswers(
        bundle.pr,
        1,
        answersFor(bundle, { groupVisits: [{ groupId: `g-${i}`, state: "reviewed", at: "2026-10-29T10:00:00.000Z" }] })
      )
    );
    const results = await Promise.allSettled(saves);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected" && r.reason instanceof AnswersConflict)).toHaveLength(19);
    const stored = await reviews.loadAnswers(bundle.pr, 1);
    expect(stored?.revision).toBe(1);
    expect(stored?.groupVisits.map((v) => v.groupId)).toEqual(["g-0"]);
  });

  it("keeps PRs apart that a flat folder name would mix up", async () => {
    const first = { ...demo(), pr: { ...demo().pr, owner: "foo-bar", repo: "baz", number: 1 } };
    const second = { ...demo(), pr: { ...demo().pr, owner: "foo", repo: "bar-baz", number: 1 } };
    await reviews.state.save(first);
    await reviews.state.save(second);
    expect((await reviews.list()).map((r) => `${r.pr.owner}/${r.pr.repo}`).toSorted()).toEqual([
      "foo-bar/baz",
      "foo/bar-baz",
    ]);
    expect(() => reviews.state.prDir({ owner: "..", repo: "x", number: 1 })).toThrow("Not a GitHub PR");
  });

  it("keeps answers it can't read aside instead of losing them", async () => {
    const pr: PrRef = demo().pr;
    await mkdir(reviews.state.prDir(pr), { recursive: true });
    await writeFile(reviews.answersPath(pr, 1), "{ broken");
    // Listing reads without moving anything.
    await reviews.list();
    expect((await readdir(reviews.state.prDir(pr))).filter((n) => n.includes("unreadable"))).toEqual([]);
    expect(await reviews.loadAnswers(pr, 1)).toBeNull();
    await writeFile(reviews.answersPath(pr, 1), "{ broken again");
    await new Promise((done) => setTimeout(done, 5));
    expect(await reviews.loadAnswers(pr, 1)).toBeNull();
    const aside = (await readdir(reviews.state.prDir(pr))).filter((n) => n.includes("unreadable"));
    const kept = await Promise.all(aside.map((n) => readFile(join(reviews.state.prDir(pr), n), "utf8")));
    expect(kept.toSorted()).toEqual(["{ broken", "{ broken again"]);
  });
});

describe("marking files viewed on GitHub", () => {
  /**
   * A GitHub that knows one PR at head "h1", where only "b.ts" changed since commit "h0", and that
   * refuses the file at index 1 of a batch.
   */
  function fakeGitHub() {
    const sent: { query: string; variables: Record<string, unknown> }[] = [];
    const call = async (query: string, variables: Record<string, unknown> = {}) => {
      sent.push({ query, variables });
      if (query.includes("headRefOid")) return { repository: { pullRequest: { id: "PR_1", headRefOid: "h1" } } };
      if (query.includes("object(expression")) {
        const blob = (expression: string) =>
          expression.endsWith(":gone.ts") ? null : { oid: expression === "h1:b.ts" ? "new" : "same" };
        const objects = Object.entries(variables).filter(([name]) => /^[ab]\d+$/.test(name));
        return { repository: Object.fromEntries(objects.map(([name, value]) => [name, blob(String(value))])) };
      }
      throw new GraphqlResponseError(
        { method: "POST", url: "/graphql", query },
        {},
        {
          data: { f0: { clientMutationId: null } },
          errors: [
            {
              type: "UNPROCESSABLE",
              message: "No such file",
              path: ["f1"],
              extensions: {},
              locations: [{ line: 1, column: 1 }],
            },
          ],
        }
      );
    };
    const fake = Object.assign(call, { defaults: () => fake, endpoint: {} }) as unknown as Parameters<
      typeof githubViewedFiles
    >[1];
    return { fake, sent };
  }

  it("reports the files GitHub refused", async () => {
    const { fake } = fakeGitHub();
    const viewedFiles = githubViewedFiles("token", fake);
    const pr = { owner: "acme", repo: "shop", number: 1 };
    expect(await viewedFiles.setViewed(pr, ["a.ts", "gone.ts"], true, "h1")).toEqual({
      failed: ["gone.ts"],
      changed: [],
    });
  });

  it("ticks only the files that are the same as at the reviewed commit once the PR moved on", async () => {
    const { fake, sent } = fakeGitHub();
    const viewedFiles = githubViewedFiles("token", fake);
    const pr = { owner: "acme", repo: "shop", number: 1 };
    // "gone.ts" is missing at both commits: unchanged, so it's ticked (and refused, as index 1).
    expect(await viewedFiles.setViewed(pr, ["a.ts", "gone.ts", "b.ts"], true, "h0")).toEqual({
      failed: ["gone.ts"],
      changed: ["b.ts"],
    });
    const marked = sent.at(-1)!;
    expect(marked.query).toContain("markFileAsViewed");
    expect(Object.values(marked.variables)).toEqual(["a.ts", "gone.ts", "PR_1"]);
  });

  it("does every file in one request, each by its own variable", () => {
    const { query, variables } = viewedMutation(["src/a.ts", 'odd "name".ts'], true);
    expect(query).toContain("f0: markFileAsViewed(input: { pullRequestId: $id, path: $p0 })");
    expect(query).toContain("$p1: String!");
    expect(variables).toEqual({ p0: "src/a.ts", p1: 'odd "name".ts' });
    expect(viewedMutation(["x"], false).query).toContain("unmarkFileAsViewed");
  });
});

describe("the local server", () => {
  const dir = mkdtempSync(join(tmpdir(), "revonion-server-"));
  const appDir = join(dir, "app");
  const secret = join(dir, "secret.txt");
  const calls: [string, string[], boolean, string | undefined][] = [];
  const viewed: ViewedFiles = {
    viewed: async () => ["src/server.ts"],
    setViewed: async (pr, paths, isViewed, headSha) => {
      calls.push([`${pr.owner}/${pr.repo}#${pr.number}`, paths, isViewed, headSha]);
      return { failed: [], changed: [] };
    },
  };
  const logged: string[] = [];
  const reviews = new Reviews(join(dir, "reviews"));
  const server = createReviewServer({ reviews, viewed, appDir, log: (m) => logged.push(m) });
  let base = "";

  beforeEach(async () => {
    if (base) return;
    await mkdir(appDir, { recursive: true });
    writeFileSync(join(appDir, "index.html"), "<!doctype html><title>app</title>");
    writeFileSync(secret, "do not serve");
    await reviews.state.save(demo());
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const port = (server.address() as AddressInfo).port;
    base = `http://127.0.0.1:${port}`;
  });
  afterAll(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const get = (path: string) => fetch(`${base}${path}`);
  const change = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-revonion": "1" },
      body: JSON.stringify(body),
    });
  /** A raw request: fetch won't send another Host, a page whose name was rebound to 127.0.0.1 would. */
  const raw = (path: string, headers: Record<string, string> = {}) =>
    new Promise<number>((done, fail) => {
      const url = new URL(base);
      request({ host: url.hostname, port: url.port, path, headers }, (r) => done(r.statusCode ?? 0))
        .on("error", fail)
        .end();
    });

  it("serves the reviews, a review and its answers", async () => {
    const list = (await (await get("/api/reviews")).json()) as { pr: PrRef }[];
    expect(list.map((r) => r.pr.number)).toEqual([482]);
    const bundle = (await (await get("/api/reviews/acme/shop/482")).json()) as ReviewBundle;
    expect(bundle.pr.title).toBe(demo().pr.title);
    expect(await (await get("/api/reviews/acme/shop/482/rounds/1/answers")).json()).toBeNull();
    const put = await change("/api/reviews/acme/shop/482/rounds/1/answers", answersFor(demo()));
    expect(put.status).toBe(200);
    expect(((await put.json()) as ReviewAnswers).revision).toBe(1);
    const saved = (await (await get("/api/reviews/acme/shop/482/rounds/1/answers")).json()) as ReviewAnswers;
    expect(saved.answers).toHaveLength(1);
    // A save on an older revision is refused with what's stored.
    const stale = await change("/api/reviews/acme/shop/482/rounds/1/answers", answersFor(demo()));
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { answers: ReviewAnswers }).answers.revision).toBe(1);
    expect((await get("/api/reviews/acme/shop/999")).status).toBe(404);
    expect((await get("/api/reviews/..%2F..%2Fetc/shop/1")).status).toBe(400);
  });

  it("reads and sets viewed files on GitHub, for the commit the review covered", async () => {
    expect(await (await get("/api/reviews/acme/shop/482/viewed")).json()).toEqual({ paths: ["src/server.ts"] });
    const marked = await change("/api/reviews/acme/shop/482/viewed", { paths: ["a.ts"], viewed: true, headSha: "abc" });
    expect(await marked.json()).toEqual({ failed: [], changed: [] });
    expect(calls).toEqual([["acme/shop#482", ["a.ts"], true, "abc"]]);
    expect((await change("/api/reviews/acme/shop/482/viewed", { paths: "a.ts", viewed: true })).status).toBe(400);
  });

  it("answers only requests to this machine, and changes only with its header", async () => {
    expect(await raw("/api/reviews", { host: "evil.example" })).toBe(403);
    const crossSite = await fetch(`${base}/api/reviews/acme/shop/482/viewed`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paths: ["a.ts"], viewed: false }),
    });
    expect(crossSite.status).toBe(403);
  });

  it("serves only the app's files, and no address can take it down", async () => {
    expect(await (await fetch(`${base}/..%2Fsecret.txt`)).text()).not.toContain("do not serve");
    expect(await (await fetch(`${base}/some/route`)).text()).toContain("<title>app</title>");
    expect(await raw("/%E0")).toBe(400);
    expect(await raw("/api/reviews/%E0/x/1")).toBe(400);
    // Still there.
    expect((await get("/api/reviews")).status).toBe(200);
  });

  it("refuses a new round when the newest one covers the PR's head, read from GitHub now", async () => {
    const stateDir = join(dir, "rounds");
    const covered = demo();
    let head = covered.pr.headSha;
    const generations = new Generations({
      stateDir,
      cache: new RepoCache(join(dir, "round-cache")),
      github: {
        pullRequest: async () => ({ ...covered.pr, headSha: head }),
        pullRequestForBranch: async () => null,
        checks: async () => [],
      },
      runtime: () => {
        throw new Error("no AI here");
      },
      actions: new Error("no Actions here"),
    });
    const pr = { owner: "acme", repo: "shop", number: 482 };
    // No round yet: any round is new.
    await expect(generations.checkNewRound(pr)).resolves.toBeUndefined();
    await new Reviews(stateDir).state.save(covered);
    await expect(generations.checkNewRound(pr)).rejects.toThrow(
      new RoundCovered(`Round 1 already covers ${head.slice(0, 7)}, the PR's newest commit.`)
    );
    head = "f".repeat(40);
    await expect(generations.checkNewRound(pr)).resolves.toBeUndefined();
  });

  it("starts generations, lists them, and lists PRs to start from", async () => {
    let release = () => {};
    const generations = new Generations({
      stateDir: join(dir, "gen-reviews"),
      cache: new RepoCache(join(dir, "gen-cache")),
      github: {
        pullRequest: () =>
          new Promise((_, fail) => {
            release = () => fail(new Error("stopped by the test"));
          }),
        pullRequestForBranch: async () => null,
        checks: async () => [],
      },
      runtime: () => {
        throw new Error("no AI here");
      },
      actions: new Error("no Actions here"),
    });
    const listing: PrListing = {
      owner: "acme",
      repo: "shop",
      number: 482,
      title: "T",
      url: "https://github.com/acme/shop/pull/482",
      author: { login: "a", avatarUrl: "" },
      isDraft: false,
      createdAt: "2026-11-02T10:00:00Z",
      updatedAt: "2026-11-03T10:00:00Z",
      headSha: "abc1234",
      changedFiles: 3,
      additions: 10,
      deletions: 2,
      mergeable: "mergeable",
      checks: "success",
      reviewers: [],
    };
    const viewerOf = { login: "me", avatarUrl: "" };
    const withGenerations = createReviewServer({
      reviews,
      viewed,
      generations,
      prs: {
        lists: async () => ({ viewer: viewerOf, reviewRequested: [listing], mine: [] }),
        find: async (pr) => (pr.number === 482 ? listing : null),
        viewer: async () => ({ ...viewerOf, name: "Me", url: "https://github.com/me" }),
      },
      about: { token: "gh", storage: "/home/me/.local/share/revonion/reviews", version: "1.2.3" },
      log: () => {},
    });
    await new Promise<void>((done) => withGenerations.listen(0, "127.0.0.1", done));
    const port = (withGenerations.address() as AddressInfo).port;
    const at = `http://127.0.0.1:${port}`;
    const post = (body: unknown) =>
      fetch(`${at}/api/generations`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-revonion": "1" },
        body: JSON.stringify(body),
      });
    try {
      const started = await post({ owner: "acme", repo: "shop", number: 482, runner: "local" });
      expect(started.status).toBe(202);
      const { id, state } = (await started.json()) as { id: string; state: string };
      expect(state).toBe("running");
      expect((await post({ owner: "acme", repo: "shop", number: 482, runner: "local" })).status).toBe(409);
      expect((await post({ owner: "acme", repo: "shop", number: 482, runner: "somewhere" })).status).toBe(400);
      expect((await post({ owner: "acme", repo: "shop", number: 482, runner: "local", newRound: "yes" })).status).toBe(
        400
      );
      expect((await post({ owner: "acme", repo: "shop", number: 482, runner: "local", maxCostUsd: -1 })).status).toBe(
        400
      );
      release();
      await new Promise((done) => setTimeout(done, 20));
      const one = (await (await fetch(`${at}/api/generations/${id}`)).json()) as {
        state: string;
        error: string;
      };
      expect(one).toMatchObject({ state: "failed", error: "stopped by the test" });
      expect(((await (await fetch(`${at}/api/generations`)).json()) as unknown[]).length).toBe(1);
      expect(await (await fetch(`${at}/api/profile`)).json()).toEqual({
        github: { login: "me", avatarUrl: "", name: "Me", url: "https://github.com/me" },
        token: "gh",
        storage: "/home/me/.local/share/revonion/reviews",
        version: "1.2.3",
      });
      expect(await (await fetch(`${at}/api/prs`)).json()).toEqual({
        viewer: viewerOf,
        reviewRequested: [listing],
        mine: [],
      });
      // One PR, pasted into the search: as the lists show it, or that GitHub has none.
      expect(await (await fetch(`${at}/api/prs/acme/shop/482`)).json()).toEqual(listing);
      expect((await fetch(`${at}/api/prs/acme/shop/7`)).status).toBe(404);
    } finally {
      withGenerations.close();
    }
    // Without GitHub, the server says so; the profile says why.
    expect(await (await get("/api/profile")).json()).toMatchObject({ github: null, error: "No GitHub access." });
    expect((await get("/api/generations")).status).toBe(503);
    expect((await get("/api/prs")).status).toBe(503);
    expect((await get("/api/prs/acme/shop/1")).status).toBe(503);
  });

  it("says why viewed files aren't available", async () => {
    const offline = createReviewServer({ reviews, viewed: new Error("No GitHub token."), log: () => {} });
    await new Promise<void>((done) => offline.listen(0, "127.0.0.1", done));
    const port = (offline.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/api/reviews/acme/shop/482/viewed`, {});
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "No GitHub token." });
    offline.close();
  });
});

describe("the PRs to review", () => {
  const node = (number: number, patch: Record<string, unknown> = {}) => ({
    number,
    title: `PR ${number}`,
    url: `https://github.com/acme/shop/pull/${number}`,
    isDraft: false,
    createdAt: "2026-11-02T10:00:00Z",
    updatedAt: "2026-11-03T10:00:00Z",
    headRefOid: "abc1234",
    changedFiles: 3,
    additions: 10,
    deletions: 2,
    mergeable: "CONFLICTING",
    author: { login: "author", avatarUrl: "https://a/author" },
    repository: { name: "shop", owner: { login: "acme" } },
    reviewRequests: { nodes: [{ requestedReviewer: { __typename: "Team", name: "Core", slug: "core" } }] },
    latestReviews: {
      nodes: [
        { state: "APPROVED", author: { login: "ann", avatarUrl: "https://a/ann" } },
        { state: "COMMENTED", author: { login: "author", avatarUrl: "https://a/author" } },
      ],
    },
    commits: { nodes: [{ commit: { statusCheckRollup: { state: "ERROR" } } }] },
    timelineItems: {
      nodes: [
        { createdAt: "2026-11-01T09:00:00Z", requestedReviewer: { login: "me" } },
        { createdAt: "2026-11-02T09:00:00Z", requestedReviewer: { login: "bob" } },
        { createdAt: "2026-11-02T12:00:00Z", requestedReviewer: { login: "me" } },
      ],
    },
    ...patch,
  });

  it("are the open PRs asking for your review and your own, page after page, with what a list shows", async () => {
    const queries: { q: string; after: string | null }[] = [];
    const call = async (_query: string, { q, after }: { q: string; after: string | null }) => {
      queries.push({ q, after });
      const mine = q.includes("author:@me");
      const firstPage = after === null && !mine;
      return {
        viewer: { login: "me", name: "Me Myself", avatarUrl: "https://a/me" },
        search: {
          pageInfo: { hasNextPage: firstPage, endCursor: firstPage ? "c1" : null },
          nodes: mine ? [node(9, { reviewRequests: null, latestReviews: null })] : [node(firstPage ? 1 : 2), {}, null],
        },
      };
    };
    const fake = Object.assign(call, { defaults: () => fake, endpoint: {} }) as unknown as Parameters<
      typeof githubPrFinder
    >[1];
    const { viewer, reviewRequested, mine } = await githubPrFinder("token", fake).lists();
    expect(queries.every(({ q }) => q.startsWith("is:pr is:open archived:false"))).toBe(true);
    expect(queries.filter(({ q }) => q.includes("review-requested:@me")).map((x) => x.after)).toEqual([null, "c1"]);
    expect(viewer).toEqual({ login: "me", name: "Me Myself", avatarUrl: "https://a/me" });
    expect(reviewRequested.map((pr) => pr.number)).toEqual([1, 2]);
    expect(reviewRequested[0]).toMatchObject({
      author: { login: "author", avatarUrl: "https://a/author" },
      changedFiles: 3,
      mergeable: "conflicting",
      checks: "failure",
      // The latest time your review was asked for.
      reviewRequestedAt: "2026-11-02T12:00:00Z",
      // The author's own comments don't make them a reviewer.
      reviewers: [
        { who: { login: "ann", avatarUrl: "https://a/ann" }, state: "approved" },
        { who: { team: "Core" }, state: "requested" },
      ],
    });
    expect(mine.map((pr) => [pr.number, pr.reviewers])).toEqual([[9, []]]);
  });

  it("also show the other reviews' PRs, open or done, looked up by number in one request", async () => {
    const lookups: Record<string, unknown>[] = [];
    const call = async (query: string, variables: Record<string, unknown>) => {
      if (query.includes("search(")) {
        return {
          viewer: { login: "me", name: null, avatarUrl: "" },
          search: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node(1)] },
        };
      }
      lookups.push(variables);
      return { p0: { pullRequest: node(5, { state: "MERGED" }) }, p1: null };
    };
    const fake = Object.assign(call, { defaults: () => fake, endpoint: {} }) as unknown as Parameters<
      typeof githubPrFinder
    >[1];
    const lists = await githubPrFinder("token", fake).lists([
      { owner: "acme", repo: "shop", number: 1 }, // in a list already: not asked again
      { owner: "acme", repo: "shop", number: 5 },
      { owner: "acme", repo: "shop", number: 5 },
      { owner: "gone", repo: "repo", number: 3 },
    ]);
    expect(lookups).toEqual([{ o0: "acme", r0: "shop", n0: 5, o1: "gone", r1: "repo", n1: 3 }]);
    expect(lists.others?.map((pr) => [pr.number, pr.state])).toEqual([[5, "merged"]]);
  });

  it("look up one PR, open or done, and say when GitHub has none", async () => {
    const asked: Record<string, unknown>[] = [];
    const call = async (_query: string, variables: Record<string, unknown>) => {
      asked.push(variables);
      if (variables.n === 3) {
        // GitHub answers a repository out of reach with an error, and the viewer still in its data.
        throw Object.assign(new Error("Could not resolve to a Repository"), {
          data: { viewer: { login: "me" }, repository: null },
        });
      }
      return { viewer: { login: "me" }, repository: { pullRequest: node(5, { state: "MERGED" }) } };
    };
    const fake = Object.assign(call, { defaults: () => fake, endpoint: {} }) as unknown as Parameters<
      typeof githubPrFinder
    >[1];
    const finder = githubPrFinder("token", fake);
    expect(await finder.find!({ owner: "acme", repo: "shop", number: 5 })).toMatchObject({
      number: 5,
      state: "merged",
    });
    expect(await finder.find!({ owner: "gone", repo: "repo", number: 3 })).toBeNull();
    expect(asked).toEqual([
      { o: "acme", r: "shop", n: 5 },
      { o: "gone", r: "repo", n: 3 },
    ]);
  });

  it("puts a reviewer asked again after their review back to waiting", () => {
    const reviewers = reviewersOf({
      author: { login: "author" },
      latestReviews: { nodes: [{ state: "CHANGES_REQUESTED", author: { login: "ann", avatarUrl: "" } }] },
      reviewRequests: { nodes: [{ requestedReviewer: { login: "ann", avatarUrl: "" } }] },
    });
    expect(reviewers).toEqual([{ who: { login: "ann", avatarUrl: "" }, state: "requested" }]);
  });
});
