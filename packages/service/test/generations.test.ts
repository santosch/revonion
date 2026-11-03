import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StateDir, type GitHubSource } from "@onion-review/engine";
import { parseBundle, type PullRequest, type ReviewBundle } from "@onion-review/schema";
import { demoBundle } from "@onion-review/ui/demo";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TestRepo } from "@onion-review/engine/testing";
import { ARTIFACT_NAME, generateInActions, type ActionsApi } from "../src/actions.ts";
import { Generations, GenerationBusy, type Generation } from "../src/generations.ts";
import { RepoCache } from "../src/repo-cache.ts";

/** A repository standing in for GitHub: a base, a PR branch, and the PR's ref as GitHub has it. */
function upstream() {
  const repo = new TestRepo();
  repo.write({ "src/a.ts": "export const a = 1;\n" });
  const base = repo.commit("base");
  repo.git("checkout", "--quiet", "-b", "feat");
  repo.write({ "src/a.ts": "export const a = 2;\n", "src/b.ts": "export const b = 1;\n" });
  const head = repo.commit("change");
  repo.git("update-ref", "refs/pull/7/head", head);
  repo.git("checkout", "--quiet", "main");
  // Slim clones from a local repository need what GitHub allows anyway.
  repo.git("config", "uploadpack.allowFilter", "true");
  return { repo, base, head };
}

const pullRequest = (base: string, head: string): PullRequest => ({
  owner: "acme",
  repo: "shop",
  number: 7,
  url: "https://github.com/acme/shop/pull/7",
  title: "Change a",
  body: "",
  author: "someone",
  isDraft: false,
  baseRef: "main",
  headRef: "feat",
  baseSha: base,
  headSha: head,
  labels: [],
  linkedIssues: [],
});

const finished = async (generations: Generations, id: string): Promise<Generation> => {
  for (let i = 0; i < 200; i++) {
    const generation = generations.get(id)!;
    if (generation.state !== "running") return generation;
    await new Promise((done) => setTimeout(done, 25));
  }
  throw new Error("still running");
};

describe("generating on this machine", () => {
  let dir: string;
  let source: ReturnType<typeof upstream>;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "onion-review-generate-"));
    source = upstream();
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    source.repo.remove();
  });

  const setUp = (github?: Partial<GitHubSource>) => {
    const cache = new RepoCache(join(dir, "cache"), () => `file://${source.repo.dir}`);
    const generations = new Generations({
      stateDir: join(dir, "reviews"),
      cache,
      github: {
        pullRequest: async () => pullRequest(source.base, source.head),
        pullRequestForBranch: async () => 7,
        checks: async () => [],
        ...github,
      },
      runtime: () => {
        throw new Error("no AI in these tests");
      },
      actions: new Error("not in these tests"),
    });
    return { cache, generations };
  };

  it("checks the PR out from the cache, reviews it, keeps the round and removes the checkout", async () => {
    const { generations } = setUp();
    const started = generations.start({ pr: { owner: "acme", repo: "shop", number: 7 }, runner: "local", ai: false });
    const done = await finished(generations, started.id);
    expect(done.error).toBeUndefined();
    expect(done).toMatchObject({ state: "done", round: 1 });
    expect(done.log.map((l) => l.message)).toContain("Cloning acme/shop (once; later runs only fetch)…");
    const bundle = await new StateDir(join(dir, "reviews")).latest({ owner: "acme", repo: "shop", number: 7 });
    expect(bundle?.files.map((f) => f.path).toSorted()).toEqual(["src/a.ts", "src/b.ts"]);
    expect(readdirSync(join(dir, "cache", "worktrees"))).toEqual([]);

    // A second run only fetches.
    const again = await finished(
      generations,
      generations.start({ pr: { owner: "acme", repo: "shop", number: 7 }, runner: "local", ai: false }).id
    );
    expect(again.state).toBe("done");
    expect(again.log.map((l) => l.message)).not.toContain("Cloning acme/shop (once; later runs only fetch)…");
  });

  it("runs one generation per PR at a time and says why one failed", async () => {
    const { generations } = setUp({
      pullRequest: async () => {
        throw new Error("GitHub is down");
      },
    });
    const pr = { owner: "acme", repo: "shop", number: 7 };
    const first = generations.start({ pr, runner: "local", ai: false });
    expect(() => generations.start({ pr, runner: "local", ai: false })).toThrow(GenerationBusy);
    expect(await finished(generations, first.id)).toMatchObject({ state: "failed", error: "GitHub is down" });
    expect(() => generations.start({ pr: { owner: "..", repo: "x", number: 1 }, runner: "local", ai: false })).toThrow(
      "Not a GitHub PR"
    );
  });

  it("refuses GitHub Actions when it isn't set up, and sorting-only runs there", async () => {
    const { generations } = setUp();
    const pr = { owner: "acme", repo: "shop", number: 7 };
    const inActions = await finished(generations, generations.start({ pr, runner: "github-actions", ai: true }).id);
    expect(inActions).toMatchObject({ state: "failed", error: "not in these tests" });
  });
});

describe("generating in GitHub Actions", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "onion-review-actions-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const demo = (): ReviewBundle => {
    const parsed = parseBundle(demoBundle);
    if (!parsed.ok) throw new Error(parsed.error);
    return { ...parsed.value, round: { number: 1 } };
  };

  function fakeActions(bundle: unknown, conclusion = "success") {
    const calls: { inputs?: Record<string, string> } = {};
    let looks = 0;
    const api: ActionsApi = {
      defaultBranch: async () => "main",
      dispatch: async (_owner, _repo, _ref, inputs) => {
        calls.inputs = inputs;
      },
      findRun: async () =>
        ++looks > 1 ? { id: 1, url: "https://github.com/run/1", status: "queued", conclusion: null } : null,
      run: async () => ({ id: 1, url: "https://github.com/run/1", status: "completed", conclusion }),
      artifact: async (_owner, _repo, _id, name) =>
        name === ARTIFACT_NAME ? zipSync({ "acme/shop/482/round-1.json": strToU8(JSON.stringify(bundle)) }) : null,
    };
    return { api, calls };
  }

  it("starts the workflow, follows the run, and keeps its review as the next round", async () => {
    const state = new StateDir(join(dir, "reviews"));
    const earlier = demo();
    await state.save({ ...earlier, pr: { ...earlier.pr, headSha: "0000000000000000000000000000000000000001" } });
    const { api, calls } = fakeActions(demo());
    const log: string[] = [];
    const bundle = await generateInActions(api, demo().pr, {
      request: "req-1",
      maxCostUsd: 3,
      stateDir: join(dir, "reviews"),
      log: (m) => log.push(m),
      pollMs: 1,
    });
    expect(calls.inputs).toEqual({ "pr": "482", "request": "req-1", "model": "", "max-cost": "3" });
    expect(bundle.round.number).toBe(2);
    expect((await state.latest(demo().pr))?.round.number).toBe(2);
    expect(log).toContain("Running in GitHub Actions: https://github.com/run/1");
  });

  it("says why a run didn't give a review", async () => {
    const options = { request: "r", stateDir: join(dir, "reviews"), log: () => {}, pollMs: 1 };
    await expect(generateInActions(fakeActions(demo(), "failure").api, demo().pr, options)).rejects.toThrow(
      'The run ended with "failure": https://github.com/run/1'
    );
    const other = { ...demo(), pr: { ...demo().pr, number: 999 } };
    await expect(generateInActions(fakeActions(other).api, demo().pr, options)).rejects.toThrow("about another PR");
    const missing: ActionsApi = {
      ...fakeActions(demo()).api,
      dispatch: async () => {
        throw Object.assign(new Error("Not Found"), { status: 404 });
      },
    };
    await expect(generateInActions(missing, demo().pr, options)).rejects.toThrow("has no onion-review.yml workflow");
    expect(existsSync(join(dir, "reviews"))).toBe(false);
  });
});
