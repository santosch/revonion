import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseBundle, SCHEMA_VERSION, type PrRef, type ReviewAnswers, type ReviewBundle } from "@onion-review/schema";
import { demoBundle } from "@onion-review/ui/demo";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { Reviews } from "../src/reviews.ts";
import { createReviewServer } from "../src/server.ts";
import { viewedMutation, type ViewedFiles } from "../src/viewed.ts";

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
  answers: [
    {
      questionId: bundle.questions[0]!.id,
      optionId: bundle.questions[0]!.options[0]!.id,
      answeredAt: "2026-10-29T10:00:00.000Z",
    },
  ],
  groupVisits: [],
  layers: [],
  lineComments: [],
  ...patch,
});

describe("reviews kept on this machine", () => {
  let dir: string;
  let reviews: Reviews;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "onion-review-reviews-"));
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

  it("keeps answers it can't read aside instead of losing them", async () => {
    const pr: PrRef = demo().pr;
    await mkdir(reviews.state.prDir(pr), { recursive: true });
    await writeFile(reviews.answersPath(pr, 1), "{ broken");
    expect(await reviews.loadAnswers(pr, 1)).toBeNull();
    expect(await readFile(`${reviews.answersPath(pr, 1)}.unreadable`, "utf8")).toBe("{ broken");
  });
});

describe("marking files viewed on GitHub", () => {
  it("does every file in one request, each by its own variable", () => {
    const { query, variables } = viewedMutation(["src/a.ts", 'odd "name".ts'], true);
    expect(query).toContain("f0: markFileAsViewed(input: { pullRequestId: $id, path: $p0 })");
    expect(query).toContain("$p1: String!");
    expect(variables).toEqual({ p0: "src/a.ts", p1: 'odd "name".ts' });
    expect(viewedMutation(["x"], false).query).toContain("unmarkFileAsViewed");
  });
});

describe("the local server", () => {
  const dir = mkdtempSync(join(tmpdir(), "onion-review-server-"));
  const appDir = join(dir, "app");
  const secret = join(dir, "secret.txt");
  const calls: [string, string[], boolean][] = [];
  const viewed: ViewedFiles = {
    viewed: async () => ["src/server.ts"],
    setViewed: async (pr, paths, isViewed) => {
      calls.push([`${pr.owner}/${pr.repo}#${pr.number}`, paths, isViewed]);
    },
  };
  const reviews = new Reviews(join(dir, "reviews"));
  const server = createReviewServer({ reviews, viewed, appDir });
  let base = "";

  beforeEach(async () => {
    if (base) return;
    await mkdir(appDir, { recursive: true });
    writeFileSync(join(appDir, "index.html"), "<!doctype html><title>app</title>");
    writeFileSync(secret, "do not serve");
    await reviews.state.save(demo());
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const change = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-onion-review": "1" },
      body: JSON.stringify(body),
    });

  it("serves the reviews, a review and its answers", async () => {
    const list = (await (await fetch(`${base}/api/reviews`)).json()) as { pr: PrRef }[];
    expect(list.map((r) => r.pr.number)).toEqual([482]);
    const bundle = (await (await fetch(`${base}/api/reviews/acme/shop/482`)).json()) as ReviewBundle;
    expect(bundle.pr.title).toBe(demo().pr.title);
    expect(await (await fetch(`${base}/api/reviews/acme/shop/482/rounds/1/answers`)).json()).toBeNull();
    expect((await change("/api/reviews/acme/shop/482/rounds/1/answers", answersFor(demo()))).status).toBe(200);
    const saved = (await (await fetch(`${base}/api/reviews/acme/shop/482/rounds/1/answers`)).json()) as ReviewAnswers;
    expect(saved.answers).toHaveLength(1);
    expect((await fetch(`${base}/api/reviews/acme/shop/999`)).status).toBe(404);
  });

  it("reads and sets viewed files on GitHub", async () => {
    expect(await (await fetch(`${base}/api/reviews/acme/shop/482/viewed`)).json()).toEqual({
      paths: ["src/server.ts"],
    });
    expect((await change("/api/reviews/acme/shop/482/viewed", { paths: ["a.ts"], viewed: true })).status).toBe(200);
    expect(calls).toEqual([["acme/shop#482", ["a.ts"], true]]);
    expect((await change("/api/reviews/acme/shop/482/viewed", { paths: "a.ts", viewed: true })).status).toBe(400);
  });

  it("only serves this machine, takes changes only with its header, and never files outside the app", async () => {
    // fetch won't send another Host, a page whose name was rebound to 127.0.0.1 would.
    const elsewhere = await new Promise<number>((done, fail) => {
      const url = new URL(base);
      request({ host: url.hostname, port: url.port, path: "/api/reviews", headers: { host: "evil.example" } }, (r) =>
        done(r.statusCode ?? 0)
      )
        .on("error", fail)
        .end();
    });
    expect(elsewhere).toBe(403);
    const crossSite = await fetch(`${base}/api/reviews/acme/shop/482/viewed`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paths: ["a.ts"], viewed: false }),
    });
    expect(crossSite.status).toBe(403);
    const escape = await fetch(`${base}/..%2Fsecret.txt`);
    expect(await escape.text()).not.toContain("do not serve");
    expect(await (await fetch(`${base}/some/route`)).text()).toContain("<title>app</title>");
  });

  it("says why viewed files aren't available", async () => {
    const offline = createReviewServer({ reviews, viewed: new Error("No GitHub token.") });
    await new Promise<void>((done) => offline.listen(0, "127.0.0.1", done));
    const response = await fetch(
      `http://127.0.0.1:${(offline.address() as AddressInfo).port}/api/reviews/acme/shop/482/viewed`
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "No GitHub token." });
    offline.close();
  });
});
