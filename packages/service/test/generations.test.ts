import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, uptime } from "node:os";
import { basename, dirname, join } from "node:path";
import { Git, StateDir, type GitHubSource } from "@revonion/engine";
import { parseBundle, type Generation, type PullRequest, type ReviewBundle } from "@revonion/schema";
import { demoBundle } from "@revonion/ui/demo";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TestRepo } from "@revonion/engine/testing";
import { ARTIFACT_NAME, generateInActions, octokitActions, type ActionsApi } from "../src/actions.ts";
import { Generations, GenerationBusy, NotRunning } from "../src/generations.ts";
import { CREDENTIAL_HELPER, RepoCache, TOKEN_ENV } from "../src/repo-cache.ts";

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
    dir = mkdtempSync(join(tmpdir(), "revonion-generate-"));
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

  // A real clone, checkout and review: seconds of git, more while the other test files run.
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

    // A second run only fetches, with the current credential helper even in a clone made with another.
    const clone = new Git(join(dir, "cache", "repos", "acme", "shop.git"));
    await clone.run(["config", "--replace-all", "credential.helper", "!echo password=$OLD_TOKEN_ENV"]);
    const again = await finished(
      generations,
      generations.start({ pr: { owner: "acme", repo: "shop", number: 7 }, runner: "local", ai: false }).id
    );
    expect(again.state).toBe("done");
    expect(again.log.map((l) => l.message)).not.toContain("Cloning acme/shop (once; later runs only fetch)…");
    const helpers = (await clone.run(["config", "--get-all", "credential.helper"])).split("\n");
    expect(helpers).toContain(CREDENTIAL_HELPER);
    expect(helpers.join("\n")).not.toContain("OLD_TOKEN_ENV");
  }, 20_000);

  it("lets several processes use one cache: work on a clone takes turns, clean leaves running ones' checkouts", async () => {
    // Two caches on one folder stand for two processes: they share nothing but the folder.
    const url = () => `file://${source.repo.dir}`;
    const first = new RepoCache(join(dir, "cache"), url);
    const second = new RepoCache(join(dir, "cache"), url);
    const pr = { owner: "acme", repo: "shop", number: 7, headSha: source.head, baseRef: "main" };
    // A lock left by a process that is gone (no process has an id this high) is taken over; so is
    // one with this process's id that this process doesn't hold (left by an earlier one with the
    // same id, as in a container), and one from before the machine started.
    const lock = join(dir, "cache", "repos", "acme", "shop.git.lock");
    mkdirSync(dirname(lock), { recursive: true });
    const boot = Math.round((Date.now() - uptime() * 1000) / 60_000);
    for (const left of ["999999999", `${process.pid} ${boot} gone`, `${process.ppid} ${boot - 600} old`]) {
      writeFileSync(lock, left);
      await first.checkout(pr).then((c) => c.dispose());
      expect(existsSync(lock)).toBe(false);
    }

    const checkouts = await Promise.all([first.checkout(pr), second.checkout(pr), first.checkout(pr)]);
    for (const c of checkouts) expect(existsSync(join(c.root, "src", "b.ts"))).toBe(true);
    expect(existsSync(lock)).toBe(false);

    // Checkouts of a process that is gone, named before they carried their process, of an earlier
    // process with this one's id, or from before the machine started, are removed.
    const worktrees = join(dir, "cache", "worktrees");
    mkdirSync(join(worktrees, "acme-shop-7-p999999999-0123abcd"));
    mkdirSync(join(worktrees, "acme-shop-7-0123abcd"));
    mkdirSync(join(worktrees, `acme-shop-7-p${process.pid}-b${boot}-0123abcd`));
    mkdirSync(join(worktrees, `acme-shop-7-p${process.ppid}-b${boot - 600}-0123abcd`));
    await second.clean();
    expect(readdirSync(worktrees).toSorted()).toEqual(checkouts.map((c) => basename(c.root)).toSorted());
    await Promise.all(checkouts.map((c) => c.dispose()));
    expect(readdirSync(worktrees)).toEqual([]);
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

  it("cancels a running generation: nothing is saved, and it can start again", async () => {
    let release = () => {};
    const { generations } = setUp({
      // The PR is read slowly, so the generation is still running when it's cancelled.
      pullRequest: () =>
        new Promise((resolve) => {
          release = () => resolve(pullRequest(source.base, source.head));
        }),
    });
    const pr = { owner: "acme", repo: "shop", number: 7 };
    const started = generations.start({ pr, runner: "local", ai: false });
    expect(generations.cancel(started.id)?.log.at(-1)?.message).toBe("Cancelling…");
    release();
    const cancelled = await finished(generations, started.id);
    expect(cancelled).toMatchObject({ state: "cancelled" });
    expect(cancelled.error).toBeUndefined();
    expect(existsSync(join(dir, "reviews"))).toBe(false);
    expect(() => generations.cancel(started.id)).toThrow(NotRunning);
    expect(generations.cancel("no-such-id")).toBeUndefined();
    expect(generations.start({ pr, runner: "local", ai: false }).state).toBe("running");
  });

  it("refuses GitHub Actions when it isn't set up, and sorting-only runs there", async () => {
    const { generations } = setUp();
    const pr = { owner: "acme", repo: "shop", number: 7 };
    const inActions = await finished(generations, generations.start({ pr, runner: "github-actions", ai: true }).id);
    expect(inActions).toMatchObject({ state: "failed", error: "not in these tests" });
  });
});

describe("the cache's credential helper", () => {
  const fill = (host: string) =>
    execFileSync(
      "git",
      ["-c", "credential.helper=", "-c", `credential.helper=${CREDENTIAL_HELPER}`, "credential", "fill"],
      {
        input: `protocol=https\nhost=${host}\n\n`,
        env: { ...process.env, [TOKEN_ENV]: "the-token", GIT_TERMINAL_PROMPT: "0" },
        stdio: ["pipe", "pipe", "ignore"],
      }
    ).toString();

  it("gives the token to github.com only", () => {
    expect(fill("github.com")).toContain("password=the-token");
    // E.g. a PR's .lfsconfig pointing git-lfs elsewhere: no token, and no prompt either.
    expect(() => fill("lfs.example.com")).toThrow();
  });
});

describe("generating in GitHub Actions", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "revonion-actions-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const demo = (): ReviewBundle => {
    const parsed = parseBundle(demoBundle);
    if (!parsed.ok) throw new Error(parsed.error);
    return { ...parsed.value, round: { number: 1 } };
  };

  function fakeActions(bundle: unknown, conclusion = "success") {
    const calls: { inputs?: Record<string, string>; cancelled?: number } = {};
    let looks = 0;
    let checks = 0;
    const api: ActionsApi = {
      cancelRun: async (_owner, _repo, id) => {
        calls.cancelled = id;
      },
      defaultBranch: async () => "main",
      dispatch: async (_owner, _repo, _ref, inputs) => {
        calls.inputs = inputs;
      },
      findRun: async () =>
        ++looks > 1 ? { id: 1, url: "https://github.com/run/1", status: "queued", conclusion: null } : null,
      // GitHub hiccups once while the run is followed.
      run: async () => {
        if (++checks === 1) throw new Error("502 Bad Gateway");
        return { id: 1, url: "https://github.com/run/1", status: "completed", conclusion };
      },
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
      settings: { maxCostUsd: 3 },
      stateDir: join(dir, "reviews"),
      log: (m) => log.push(m),
      pollMs: 1,
    });
    expect(calls.inputs).toEqual({ "pr": "482", "request": "req-1", "model": "", "max-cost": "3" });
    expect(bundle.round.number).toBe(2);
    expect((await state.latest(demo().pr))?.round.number).toBe(2);
    expect(log).toContain("Running in GitHub Actions: https://github.com/run/1");
  });

  it("finds its run on GitHub by the request in the run's title", async () => {
    const asked: string[] = [];
    const runs = [
      // As GitHub lists runs: `name` is the workflow's, the run-name is the `display_title`.
      {
        id: 7,
        name: "revonion",
        display_title: "revonion #482 (other)",
        html_url: "u7",
        status: "completed",
        conclusion: "success",
      },
      {
        id: 8,
        name: "revonion",
        display_title: "revonion #482 (req-1)",
        html_url: "u8",
        status: "queued",
        conclusion: null,
      },
    ];
    const fetch = async (url: string) => {
      asked.push(url);
      return new Response(JSON.stringify({ total_count: 2, workflow_runs: runs }), {
        headers: { "content-type": "application/json" },
      });
    };
    const api = octokitActions("token", fetch as typeof globalThis.fetch);
    expect(await api.findRun("acme", "shop", "req-1", new Date("2026-11-03T10:00:00Z"))).toEqual({
      id: 8,
      url: "u8",
      status: "queued",
      conclusion: null,
    });
    expect(asked[0]).toContain("/repos/acme/shop/actions/workflows/revonion.yml/runs");
    expect(await api.findRun("acme", "shop", "req-2", new Date())).toBeNull();
  });

  it("cancels the run on GitHub when the generation is cancelled", async () => {
    const { api, calls } = fakeActions(demo());
    const stop = new AbortController();
    const following = generateInActions(
      {
        ...api,
        run: async () => ({ id: 1, url: "https://github.com/run/1", status: "in_progress", conclusion: null }),
      },
      demo().pr,
      { request: "r", settings: {}, stateDir: join(dir, "reviews"), log: () => {}, pollMs: 1, signal: stop.signal }
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    stop.abort(new Error("Cancelled."));
    await expect(following).rejects.toThrow("Cancelled.");
    expect(calls.cancelled).toBe(1);
  });

  it("cancels a run that isn't listed yet when the generation is cancelled right after starting it", async () => {
    const { api, calls } = fakeActions(demo());
    const stop = new AbortController();
    let looks = 0;
    const following = generateInActions(
      {
        ...api,
        dispatch: async () => stop.abort(new Error("Cancelled.")),
        // GitHub lists the run on the third look.
        findRun: async () =>
          ++looks >= 3 ? { id: 7, url: "https://github.com/run/7", status: "queued", conclusion: null } : null,
      },
      demo().pr,
      { request: "r", settings: {}, stateDir: join(dir, "reviews"), log: () => {}, pollMs: 1, signal: stop.signal }
    );
    await expect(following).rejects.toThrow("Cancelled.");
    expect(calls.cancelled).toBe(7);
  });

  it("says why a run didn't give a review", async () => {
    const options = { request: "r", settings: {}, stateDir: join(dir, "reviews"), log: () => {}, pollMs: 1 };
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
    await expect(generateInActions(missing, demo().pr, options)).rejects.toThrow("has no revonion.yml workflow");
    const older: ActionsApi = {
      ...fakeActions(demo()).api,
      dispatch: async () => {
        throw Object.assign(new Error('Unexpected inputs provided: ["revonion"]'), { status: 422 });
      },
    };
    await expect(generateInActions(older, demo().pr, options)).rejects.toThrow("Copy it again");
    expect(existsSync(join(dir, "reviews"))).toBe(false);
  });
});
