import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Evidence, PullRequest } from "@onion-review/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generate, GenerateError } from "../src/generate.ts";
import type { GitHubSource } from "../src/github.ts";
import { TestRepo } from "./helpers.ts";

/** A GitHub that knows one PR, pointing at the test repository's commits. */
function fakeGitHub(pr: () => PullRequest, branchPr: number | null = 7): GitHubSource {
  return {
    pullRequest: async () => pr(),
    pullRequestForBranch: async () => branchPr,
    checks: async (): Promise<Evidence[]> => [
      { id: "check-1", kind: "ci-check", title: "test", status: "pass", groupIds: [] },
    ],
  };
}

describe("generate", () => {
  let repo: TestRepo;
  let pr: PullRequest;

  beforeEach(() => {
    repo = new TestRepo();
    repo.git("remote", "add", "origin", "https://github.com/acme/shop.git");
    repo.write({
      "package.json": JSON.stringify({ dependencies: { react: "^18.3.1" } }, null, 2),
      "src/api/router.ts": "export const routes = [];\n",
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    });
    const base = repo.commit("base");
    repo.git("checkout", "--quiet", "-b", "feat/invoices");
    repo.write({
      "package.json": JSON.stringify({ dependencies: { "react": "^18.3.1", "pdf-lib": "^1.17.1" } }, null, 2),
      "src/api/router.ts": "export const routes = ['/invoice.pdf'];\n",
      "src/api/router.test.ts": "it('has the invoice route', () => {});\n",
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\npackages: {}\n",
      "docs/invoices.md": "# Invoices\n",
    });
    const head = repo.commit("Add invoice route");
    pr = {
      owner: "acme",
      repo: "shop",
      number: 7,
      url: "https://github.com/acme/shop/pull/7",
      title: "Download invoices",
      body: "Adds the invoice route.\n\n![Screen](https://github.com/user-attachments/assets/x.png)",
      author: "a-colleague",
      isDraft: true,
      baseRef: "main",
      headRef: "feat/invoices",
      baseSha: base,
      headSha: head,
      labels: [],
      linkedIssues: [],
    };
  });

  afterEach(() => repo.remove());

  const run = (options: Partial<Parameters<typeof generate>[0]> = {}) =>
    generate({
      cwd: repo.dir,
      github: fakeGitHub(() => pr),
      stateDir: join(repo.dir, ".onion-review"),
      now: new Date("2026-10-21T08:00:00Z"),
      ...options,
    });

  it("diffs from where the branch left its base, even after the base moved on", async () => {
    const branched = pr.baseSha;
    repo.git("checkout", "--quiet", "main");
    repo.write({ "src/api/other.ts": "export const later = 1;\n" });
    const moved = repo.commit("Later work on main");
    repo.git("checkout", "--quiet", "feat/invoices");
    pr = { ...pr, baseSha: moved };

    const { bundle } = await run();
    expect(bundle.pr).toMatchObject({ baseSha: moved, mergeBaseSha: branched });
    // The later work on main isn't part of the PR's diff.
    expect(bundle.files.map((f) => f.path)).not.toContain("src/api/other.ts");
  });

  it("takes over a PR's rounds from the repository's own .onion-review/ into the storage", async () => {
    const home = mkdtempSync(join(tmpdir(), "onion-review-home-"));
    const legacy = join(repo.dir, ".onion-review");
    const before = await run({ stateDir: legacy });
    // The repository's own folder kept rounds as owner-repo-number.
    renameSync(join(legacy, "acme", "shop", "7"), join(legacy, "acme-shop-7"));
    const previousHome = process.env.ONION_REVIEW_HOME;
    process.env.ONION_REVIEW_HOME = home;
    try {
      repo.write({ "src/api/router.ts": "export const routes = ['/invoice.pdf', '/receipt.pdf'];\n" });
      pr = { ...pr, headSha: repo.commit("Another push") };
      const { bundle, warnings } = await generate({ cwd: repo.dir, github: fakeGitHub(() => pr) });
      expect(warnings).toContain(
        `Took over 1 earlier round(s) from .onion-review/ in the repository into ${join(home, "reviews")}.`
      );
      expect(bundle.round).toEqual({ number: 2, previous: { number: 1, headSha: before.bundle.pr.headSha } });
    } finally {
      if (previousHome === undefined) delete process.env.ONION_REVIEW_HOME;
      else process.env.ONION_REVIEW_HOME = previousHome;
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("builds a valid bundle from the PR and the checkout", async () => {
    const { bundle, path, warnings } = await run();

    expect(warnings).toEqual([]);
    expect(path).toBe(join(repo.dir, ".onion-review", "acme", "shop", "7", "round-1.json"));
    expect(bundle.round).toEqual({ number: 1 });
    expect(bundle.groups[1]!.hunkIds).toHaveLength(2); // router.ts and router.test.ts
    expect(bundle.files.map((f) => f.path).toSorted()).toEqual([
      "docs/invoices.md",
      "package.json",
      "pnpm-lock.yaml",
      "src/api/router.test.ts",
      "src/api/router.ts",
    ]);
    // Biggest areas first, tests with their code; proven-harmless files get their own groups.
    expect(bundle.groups.map((g) => [g.title, g.triage.level])).toEqual([
      ["(root)", "needs-you"],
      ["src/api", "needs-you"],
      ["Documentation", "verified-harmless"],
      ["Lockfiles", "verified-harmless"],
    ]);
    expect(bundle.layers.architecture.dependencyChanges).toEqual([
      { name: "pdf-lib", ecosystem: "npm", change: "added", to: "^1.17.1" },
    ]);
    expect(bundle.layers.bigPicture.visuals).toHaveLength(1);
    expect(bundle.evidence).toHaveLength(1);
    expect(bundle.questions).toEqual([]);
  });

  it("finds the PR from the current branch", async () => {
    const { bundle } = await run({ pr: undefined });
    expect(bundle.pr.number).toBe(7);
  });

  it("keeps the round for the same commit and starts the next one for a new commit", async () => {
    await run();
    expect((await run()).bundle.round).toEqual({ number: 1 });

    const firstHead = pr.headSha;
    repo.write({ "src/api/router.ts": "export const routes = ['/invoice.pdf', '/receipt.pdf'];\n" });
    pr = { ...pr, headSha: repo.commit("Address feedback") };
    const second = await run();
    expect(second.bundle.round).toEqual({ number: 2, previous: { number: 1, headSha: firstHead } });
    expect(second.path).toMatch(/round-2\.json$/);
  });

  it("refuses to review a checkout that isn't at the PR's head", async () => {
    repo.git("checkout", "--quiet", "main");
    await expect(run()).rejects.toThrow(GenerateError);
    await expect(run()).rejects.toThrow(/The checkout is at .*, but the PR's head is/);

    const forced = await run({ force: true });
    expect(forced.warnings[0]).toMatch(/Continuing because of --force/);
    expect(forced.bundle.files.length).toBeGreaterThan(0);
  });

  it("explains when there's no PR for the branch", async () => {
    await expect(run({ pr: undefined, github: fakeGitHub(() => pr, null) })).rejects.toThrow(
      /No open PR for branch feat\/invoices/
    );
  });

  it("warns about uncommitted changes", async () => {
    repo.write({ "src/api/router.ts": "// work in progress\n" });
    const { warnings } = await run();
    expect(warnings).toEqual([expect.stringMatching(/1 file\(s\) have uncommitted changes/)]);
  });
});

describe("where onion-review keeps its data", () => {
  it("follows ONION_REVIEW_HOME, else the platform's place for app data", async () => {
    const { onionReviewHome } = await import("../src/state.ts");
    expect(onionReviewHome({ ONION_REVIEW_HOME: "/data/or" }, "linux")).toBe("/data/or");
    expect(onionReviewHome({ XDG_DATA_HOME: "/xdg" }, "linux")).toBe("/xdg/onion-review");
    expect(onionReviewHome({}, "darwin")).toMatch(/Library\/Application Support\/onion-review$/);
    expect(onionReviewHome({ APPDATA: "C:/Users/a/AppData/Roaming" }, "win32")).toBe(
      join("C:/Users/a/AppData/Roaming", "onion-review")
    );
  });
});
