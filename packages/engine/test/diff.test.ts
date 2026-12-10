import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { proofFor, roleFor } from "../src/classify.ts";
import { collectDiff, parseHunks, parseNameStatus, parseNumStat, whitespaceOnlyFiles } from "../src/diff.ts";
import { Git } from "../src/git.ts";
import { TestRepo } from "./helpers.ts";

describe("parsers", () => {
  it("reads name-status with renames and odd paths", () => {
    const output = "M\0src/a b.ts\0R100\0old/x.ts\0new/x.ts\0A\0weird\npath.ts\0";
    expect(parseNameStatus(output)).toEqual([
      { status: "modified", path: "src/a b.ts" },
      { status: "renamed", similarity: 100, previousPath: "old/x.ts", path: "new/x.ts" },
      { status: "added", path: "weird\npath.ts" },
    ]);
  });

  it("reads numstat with renames and binary files", () => {
    const output = "3\t1\tsrc/a b.ts\0" + "0\t0\t\0old/x.ts\0new/x.ts\0" + "-\t-\tlogo.png\0";
    expect(parseNumStat(output)).toEqual([
      { path: "src/a b.ts", additions: 3, deletions: 1, binary: false },
      { path: "new/x.ts", additions: 0, deletions: 0, binary: false },
      { path: "logo.png", additions: 0, deletions: 0, binary: true },
    ]);
  });

  it("parses hunks, including one-line ranges without a count", () => {
    const hunks = parseHunks("a.ts", "diff --git a/a.ts b/a.ts\n@@ -1 +1,2 @@ fn\n-a\n+b\n+c\n");
    expect(hunks).toHaveLength(1);
    expect(hunks[0]).toMatchObject({ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, patch: "-a\n+b\n+c" });
    expect(hunks[0]!.id).toMatch(/^h-[0-9a-f]{12}$/);
  });
});

describe("roleFor", () => {
  it.each([
    ["pnpm-lock.yaml", "lockfile"],
    ["packages/ui/test/model.test.ts", "test"],
    ["src/orders.spec.tsx", "test"],
    ["README.md", "docs"],
    ["requirements.txt", "code"],
    ["docs/conf.py", "code"],
    ["src/__generated__/schema.ts", "generated"],
    ["package.json", "config"],
    [".github/workflows/ci.yml", "config"],
    ["src/api/router.ts", "code"],
    ["web/src/routes/settings/translations.ts", "translation"],
    ["src/i18n/de.json", "translation"],
    ["public/locales/en/common.json", "translation"],
    ["app/messages.po", "translation"],
    ["src/translations.test.ts", "test"],
    ["src/translate.ts", "code"],
  ])("%s is %s", (path, role) => {
    expect(roleFor(path)).toBe(role);
  });
});

describe("collectDiff on a real repository", () => {
  const repo = new TestRepo();
  let base = "";
  let head = "";

  beforeAll(() => {
    repo.write({
      "src/app.ts": "export function add(a: number, b: number) {\n  return a + b;\n}\n",
      "src/space name.ts": "export const x = 1;\n",
      "src/move-me.ts": "export const moved = true;\n// a few lines\n// so git sees\n// a rename\n",
      "scripts/job.py": "def run():\n    if True:\n        print('a')\n    print('b')\n",
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
      "README.md": "# Demo\n",
    });
    base = repo.commit("base");
    repo.write({
      "src/app.ts": "export function add(a: number, b: number) {\n    return a + b;\n}\n", // indentation only
      "src/space name.ts": "export const x = 2;\n",
      "scripts/job.py": "def run():\n    if True:\n        print('a')\n        print('b')\n", // indentation = logic
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\npackages: {}\n",
      "README.md": "# Demo\n\nMore words.\n",
      "assets/logo.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 0, 0]),
    });
    repo.git("mv", "src/move-me.ts", "src/moved.ts");
    head = repo.commit("head");
  });

  afterAll(() => repo.remove());

  it("lists every file with exact paths, statuses and counts", async () => {
    const { files, omitted } = await collectDiff(new Git(repo.dir), base, head);
    const byPath = Object.fromEntries(files.map((f) => [f.path, f]));
    expect(Object.keys(byPath).toSorted()).toEqual([
      "README.md",
      "assets/logo.png",
      "pnpm-lock.yaml",
      "scripts/job.py",
      "src/app.ts",
      "src/moved.ts",
      "src/space name.ts",
    ]);
    expect(byPath["src/moved.ts"]).toMatchObject({ status: "renamed", previousPath: "src/move-me.ts", hunks: [] });
    expect(byPath["src/space name.ts"]).toMatchObject({ status: "modified", additions: 1, deletions: 1 });
    expect(byPath["assets/logo.png"]).toMatchObject({ status: "added", binary: true, hunks: [] });
    expect(omitted).toEqual([{ path: "assets/logo.png", reason: "binary" }]);
    expect(byPath["pnpm-lock.yaml"]!.hunks[0]!.role).toBe("lockfile");
  });

  it("includes both versions of shown files, for highlighting in context", async () => {
    const { files } = await collectDiff(new Git(repo.dir), base, head);
    const byPath = Object.fromEntries(files.map((f) => [f.path, f]));
    expect(byPath["src/space name.ts"]).toMatchObject({
      baseContent: "export const x = 1;\n",
      headContent: "export const x = 2;\n",
    });
    expect(byPath["assets/logo.png"]!.headContent).toBeUndefined(); // binary
    expect(byPath["src/moved.ts"]!.baseContent).toBeUndefined(); // no hunks to highlight
  });

  it("proves only what is harmless", async () => {
    const git = new Git(repo.dir);
    const { files } = await collectDiff(git, base, head);
    const whitespace = await whitespaceOnlyFiles(git, base, head, files);
    const proofs = Object.fromEntries(files.map((f) => [f.path, proofFor(f, whitespace)]));
    expect(proofs).toEqual({
      "README.md": "docs-only",
      "assets/logo.png": null,
      "pnpm-lock.yaml": "lockfile-only",
      // Re-indenting Python moves a statement into the if: never "formatting only".
      "scripts/job.py": null,
      "src/app.ts": "formatting-only",
      "src/moved.ts": "rename-only",
      "src/space name.ts": null,
    });
  });
});

describe("generated files by the repository's .gitattributes", () => {
  const repo = new TestRepo();
  let base = "";
  let head = "";

  beforeAll(() => {
    repo.write({
      ".gitattributes": [
        "/CLAUDE.md linguist-generated=true",
        ".agents/skills/** linguist-generated",
        "src/__generated__/kept.ts linguist-generated=false",
        "",
      ].join("\n"),
      "CLAUDE.md": "# Rules\n",
      ".agents/skills/fix/SKILL.md": "Fix it.\n",
      "src/__generated__/kept.ts": "export const kept = 1;\n",
      "src/app.ts": "export const app = 1;\n",
    });
    base = repo.commit("base");
    repo.write({
      // The PR marks its own code generated: the base's attributes still decide.
      ".gitattributes": "* linguist-generated\n",
      "CLAUDE.md": "# Rules\n\nMore rules.\n",
      ".agents/skills/fix/SKILL.md": "Fix it well.\n",
      "src/__generated__/kept.ts": "export const kept = 2;\n",
      "src/app.ts": "export const app = 2;\n",
    });
    head = repo.commit("head");
  });

  afterAll(() => repo.remove());

  it("proves the files the base calls generated, and only those", async () => {
    const git = new Git(repo.dir);
    const { files, generated } = await collectDiff(git, base, head);
    const whitespace = await whitespaceOnlyFiles(git, base, head, files);
    const proofs = Object.fromEntries(files.map((f) => [f.path, proofFor(f, whitespace, generated)]));
    expect(proofs).toEqual({
      ".agents/skills/fix/SKILL.md": "generated-only",
      ".gitattributes": null,
      "CLAUDE.md": "generated-only",
      "src/__generated__/kept.ts": null,
      "src/app.ts": null,
    });
    const roles = Object.fromEntries(files.map((f) => [f.path, f.hunks[0]?.role]));
    expect(roles["CLAUDE.md"]).toBe("generated");
    expect(roles["src/__generated__/kept.ts"]).toBe("code");
  });

  it("reads the attributes at the commit it is given", async () => {
    const { generated } = await collectDiff(new Git(repo.dir), base, head, head);
    expect(generated.get("src/app.ts")).toBe(true);
  });
});
