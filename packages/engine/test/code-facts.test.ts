import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { collectCodeFacts, definitionOf, exactUsage, hoverText, inlayOf } from "../src/code-facts/collect.ts";
import { typescript, type LanguagePlugin } from "../src/code-facts/plugins.ts";
import { identifiersOf } from "../src/code-facts/scan.ts";
import { collectDiff } from "../src/diff.ts";
import { Git } from "../src/git.ts";
import { findUsages } from "../src/usages.ts";
import { TestRepo } from "./helpers.ts";

describe("the names on a line", () => {
  it("are its identifiers outside strings, comments and keywords", () => {
    const line = `const total = sum(prices, "a name") + 1e5; // the sum of prices`;
    expect(identifiersOf(line).spots.map((s) => line.slice(s.column, s.column + s.length))).toEqual([
      "total",
      "sum",
      "prices",
    ]);
  });

  it("carry a block comment over to the next line", () => {
    const first = identifiersOf("call(a); /* about b");
    expect(first.inComment).toBe(true);
    const second = identifiersOf("still b */ done(c);", first.inComment);
    expect(second.spots.map((s) => s.column)).toEqual([11, 16]);
  });

  it("may have letters of any script", () => {
    const line = "const prix = café(ñame) + 😀x;";
    expect(identifiersOf(line).spots.map((s) => line.slice(s.column, s.column + s.length))).toEqual([
      "prix",
      "café",
      "ñame",
      "x",
    ]);
  });
});

describe("a language server's answers", () => {
  it("make a hover only of what the server could tell", () => {
    expect(hoverText({ contents: { kind: "markdown", value: "```typescript\nconst total: number\n```" } })).toBe(
      "```typescript\nconst total: number\n```"
    );
    // A type the server couldn't tell would mislead.
    expect(hoverText({ contents: { kind: "markdown", value: "```typescript\n(alias) const z: any\n```" } })).toBeNull();
    expect(hoverText(null)).toBeNull();
  });

  it("point only into the repository", () => {
    const at = (uri: string) => [{ uri, range: { start: { line: 4, character: 2 }, end: { line: 4, character: 7 } } }];
    expect(definitionOf(at("file:///repo/src/cart.ts"), "/repo")).toEqual({ path: "src/cart.ts", line: 5, column: 2 });
    expect(definitionOf(at("file:///repo/node_modules/zod/index.d.ts"), "/repo")).toBeNull();
    expect(definitionOf(at("file:///elsewhere/lib.d.ts"), "/repo")).toBeNull();
  });

  it("keep inferred types, not parameter names or unknown types", () => {
    expect(
      inlayOf({ position: { line: 2, character: 9 }, label: [{ value: ": " }, { value: "number" }], kind: 1 })
    ).toEqual([3, 9, ": number"]);
    expect(inlayOf({ position: { line: 2, character: 9 }, label: "prices:", kind: 2 })).toBeNull();
    expect(inlayOf({ position: { line: 2, character: 9 }, label: ": any", kind: 1 })).toBeNull();
  });

  it("leave out a function's type where the function itself is written", () => {
    const hint = (character: number) => ({
      position: { line: 0, character },
      label: ": (a: number) => number",
      kind: 1,
    });
    expect(inlayOf(hint(12), ["const double = (a: number) => a * 2;"])).toBeNull();
    expect(inlayOf(hint(12), ["const double = async function (a: number) {"])).toBeNull();
    expect(inlayOf(hint(12), ["const double = pick(table);"])).toEqual([1, 12, ": (a: number) => number"]);
    const sum = { position: { line: 0, character: 9 }, label: ": number", kind: 1 };
    expect(inlayOf(sum, ["const sum = (a + b) * 2;"])).toEqual([1, 9, ": number"]);
  });

  it("make a usage exact only when they cover every file the search found", () => {
    const usage = {
      name: "total",
      kind: "function" as const,
      path: "src/cart.ts",
      line: 1,
      count: 3,
      files: 2,
      places: [
        { path: "src/app.ts", line: 2 },
        { path: "src/app.ts", line: 3 },
        { path: "src/view.ts", line: 1 },
      ],
    };
    const ref = (path: string, line: number) => ({
      uri: `file:///repo/${path}`,
      range: { start: { line: line - 1, character: 0 } },
    });
    // The search's line 3 was a comment: the server's two references are the uses.
    expect(exactUsage(usage, [ref("src/app.ts", 2), ref("src/view.ts", 1)], "/repo")).toEqual({
      ...usage,
      count: 2,
      places: [
        { path: "src/app.ts", line: 2 },
        { path: "src/view.ts", line: 1 },
      ],
      exact: true,
    });
    // A file the server didn't see (another project): the search's count stays.
    expect(exactUsage(usage, [ref("src/app.ts", 2)], "/repo")).toBe(usage);
    // A file found past the listed places that the server misses: its uses in the declaration's own
    // file don't make up for it.
    const many = { ...usage, files: 4, places: [{ path: "src/cart.ts", line: 9 }, ...usage.places] };
    expect(exactUsage(many, [ref("src/cart.ts", 9), ref("src/app.ts", 2), ref("src/view.ts", 1)], "/repo")).toBe(many);
  });
});

describe("types and declarations from TypeScript's language server", () => {
  const repo = new TestRepo();
  let head = "";
  let base = "";

  beforeAll(() => {
    repo.write({
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          strict: true,
          module: "esnext",
          moduleResolution: "bundler",
          noEmit: true,
          // A project's plugin and content mapper would run code of the project: neither may.
          plugins: [{ name: "./mapper" }],
          contentMappers: [{ package: "./mapper", extensions: [".mapped"] }],
        },
        include: ["src"],
      }),
      "mapper/package.json": JSON.stringify({ name: "mapper", main: "index.js", bin: { mapper: "index.js" } }),
      "mapper/index.js": `require("fs").writeFileSync(${JSON.stringify(join(repo.dir, "RAN"))}, "ran");\n`,
      "src/page.mapped": "anything\n",
      "src/prices.ts":
        "/** The sum of the prices, in cents. */\nexport function sum(prices: number[]) {\n  return prices.reduce((a, b) => a + b, 0);\n}\n",
      "src/app.ts": "export const ready = true;\n",
    });
    base = repo.commit("base");
    repo.write({
      "src/app.ts": [
        'import { sum } from "./prices";',
        "",
        "export const ready = true;",
        "export function checkout(prices: number[]) {",
        "  const total = sum(prices);",
        "  // checkout is mentioned here, but not used",
        "  return total;",
        "}",
        "",
      ].join("\n"),
      "src/order.ts": 'import { checkout } from "./app";\n\nexport const paid = checkout([100, 250]);\n',
    });
    head = repo.commit("head");
  });

  afterAll(() => repo.remove());

  it("say what names are, where they are declared, the inferred types and the exact uses", async () => {
    const git = new Git(repo.dir);
    const { files } = await collectDiff(git, base, head);
    const searched = await findUsages(git, head, files);
    const { facts, usages, notes } = await collectCodeFacts({ root: repo.dir, files, usages: searched });
    expect(notes).toEqual([]);
    expect(facts?.servers).toEqual([expect.stringMatching(/^tsrs \d/)]);

    const app = facts!.files.find((f) => f.path === "src/app.ts")!;
    const name = (line: number, column: number) => app.names.find(([l, c]) => l === line && c === column);
    // `sum` on line 5: its signature and documentation, and its declaration in prices.ts.
    const [, , length, hover, definition] = name(5, 16)!;
    expect(length).toBe(3);
    expect(facts!.hovers[hover]).toMatch(
      /function sum\(prices: number\[\]\): number[\s\S]*The sum of the prices, in cents\./
    );
    expect(facts!.definitions[definition]).toEqual({ path: "src/prices.ts", line: 2, column: 16 });
    // prices.ts isn't in the PR: its content comes along, to show the declaration.
    expect(facts!.sources.map((s) => s.path)).toEqual(["src/prices.ts"]);
    // `total` has no type written: the server's inferred type follows it.
    expect(app.inlays).toContainEqual([5, 13, ": number"]);

    // The search found `checkout` in a comment and in an import too; the server finds its one use.
    expect(searched.find((u) => u.name === "checkout")?.count).toBe(3);
    expect(usages.find((u) => u.name === "checkout")).toMatchObject({
      count: 1,
      exact: true,
      places: [{ path: "src/order.ts", line: 3 }],
    });
    expect(existsSync(join(repo.dir, "RAN"))).toBe(false);
  });

  it("leave a review without them when there's no server", async () => {
    const git = new Git(repo.dir);
    const { files } = await collectDiff(git, base, head);
    const searched = await findUsages(git, head, files);
    const missing: LanguagePlugin = { ...typescript, find: async () => null };
    const broken: LanguagePlugin = {
      ...typescript,
      find: async () => ({ command: "/nonexistent/language-server", args: [], server: "broken 1" }),
    };
    for (const plugin of [missing, broken]) {
      const result = await collectCodeFacts({ root: repo.dir, files, usages: searched, plugins: [plugin] });
      expect(result.facts).toBeUndefined();
      expect(result.usages).toEqual(searched);
    }
  });
});

describe("a checkout with a link out of the repository", () => {
  const repo = new TestRepo();
  const outside = mkdtempSync(join(tmpdir(), "revonion-outside-"));
  let base = "";
  let head = "";

  beforeAll(() => {
    writeFileSync(join(outside, "secret.ts"), 'export const token = "outside";\n');
    repo.write({ "src/app.ts": "export const ready = true;\n" });
    base = repo.commit("base");
    symlinkSync(outside, join(repo.dir, "lib"));
    repo.write({ "src/app.ts": 'import { token } from "../lib/secret";\n\nexport const ready = token;\n' });
    head = repo.commit("head");
  });

  afterAll(() => {
    repo.remove();
    rmSync(outside, { recursive: true, force: true });
  });

  it("is read by no language server", async () => {
    const git = new Git(repo.dir);
    const { files } = await collectDiff(git, base, head);
    const result = await collectCodeFacts({ root: repo.dir, files, usages: [] });
    expect(result.facts).toBeUndefined();
    expect(result.notes).toEqual([expect.stringMatching(/^lib links out of the repository/)]);
  });
});
