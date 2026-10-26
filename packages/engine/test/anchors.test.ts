import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isRepoPath, MAX_SNIPPET_LINES, resolveAnchor, resolveSnippet, SourceFiles } from "../src/ai/anchors.ts";
import { collectDiff } from "../src/diff.ts";
import { Git } from "../src/git.ts";
import { TestRepo } from "./helpers.ts";

const numbered = (n: number, prefix: string) =>
  Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`).join("\n") + "\n";

describe("resolving the model's pointers", () => {
  const repo = new TestRepo();
  let sources: SourceFiles;

  beforeAll(async () => {
    repo.write({
      "src/a.ts": numbered(30, "a"),
      "src/old-name.ts": numbered(10, "x"),
      "lib/util.ts": numbered(100, "u"),
      "lib/windows.ts": "w1\r\nw2\r\n",
    });
    const base = repo.commit("base");
    const changed = numbered(30, "a").replace("a15\n", "a15 changed\n");
    repo.write({ "src/a.ts": changed });
    repo.git("mv", "src/old-name.ts", "src/new-name.ts");
    repo.write({ "src/new-name.ts": numbered(10, "x").replace("x9\n", "x9 changed\n") });
    const head = repo.commit("head");
    const git = new Git(repo.dir);
    const { files } = await collectDiff(git, base, head);
    sources = new SourceFiles(git, base, head, files);
  });
  afterAll(() => repo.remove());

  it("points into the hunk when the range lies in the diff", async () => {
    const anchor = await resolveAnchor({ path: "src/a.ts", side: "new", startLine: 15, endLine: 15 }, sources);
    expect(anchor?.hunkId).toMatch(/^h-/);
    expect(anchor?.snippet).toBeUndefined();
  });

  it("copies the code when the range lies outside the diff, on the side asked for", async () => {
    const anchor = await resolveAnchor({ path: "lib/util.ts", side: "new", startLine: 3, endLine: 4 }, sources);
    expect(anchor).toMatchObject({ startLine: 3, endLine: 4, snippet: { code: "u3\nu4", ref: "head", startLine: 3 } });
    const old = await resolveAnchor({ path: "src/a.ts", side: "old", startLine: 1, endLine: 1 }, sources);
    expect(old?.snippet).toMatchObject({ code: "a1", ref: "base" });
  });

  it("reads the old side of a moved file at its old path", async () => {
    const snippet = await resolveSnippet({ path: "src/new-name.ts", side: "old", startLine: 2, endLine: 2 }, sources);
    expect(snippet?.code).toBe("x2");
  });

  it("clamps ranges to the file and to the snippet limit, and drops what isn't there", async () => {
    const tail = await resolveAnchor({ path: "src/a.ts", side: "new", startLine: 29, endLine: 99 }, sources);
    expect(tail).toMatchObject({ startLine: 29, endLine: 30 });
    const long = await resolveSnippet({ path: "lib/util.ts", side: "new", startLine: 1, endLine: 100 }, sources);
    expect(long?.code.split("\n")).toHaveLength(MAX_SNIPPET_LINES);
    expect(await resolveAnchor({ path: "src/a.ts", side: "new", startLine: 31, endLine: 32 }, sources)).toBeNull();
    expect(await resolveAnchor({ path: "src/missing.ts", side: "new", startLine: 1, endLine: 1 }, sources)).toBeNull();
    expect(await resolveAnchor({ path: "src/new-name.ts", side: "new", startLine: 0, endLine: 1 }, sources)).toBeNull();
  });

  it("points into the hunk on the old side too", async () => {
    const anchor = await resolveAnchor({ path: "src/a.ts", side: "old", startLine: 15, endLine: 15 }, sources);
    expect(anchor?.hunkId).toMatch(/^h-/);
  });

  it("reads only files: no directories, no carriage returns in the code", async () => {
    expect(await resolveSnippet({ path: "lib", side: "new", startLine: 1, endLine: 2 }, sources)).toBeNull();
    const crlf = await resolveSnippet({ path: "lib/windows.ts", side: "new", startLine: 1, endLine: 2 }, sources);
    expect(crlf?.code).toBe("w1\nw2");
  });

  it("stays inside the repository", async () => {
    expect(isRepoPath("src/a.ts")).toBe(true);
    for (const path of ["/etc/passwd", "../outside.ts", "src/../../x", ".git/config", "C:/x"]) {
      expect(isRepoPath(path)).toBe(false);
      expect(await resolveSnippet({ path, side: "new", startLine: 1, endLine: 1 }, sources)).toBeNull();
    }
  });
});
