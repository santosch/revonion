import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { collectDiff } from "../src/diff.ts";
import { Git } from "../src/git.ts";
import { findUsages } from "../src/usages.ts";
import { TestRepo } from "./helpers.ts";

describe("where what a PR declares is used", () => {
  const repo = new TestRepo();
  let base = "";
  let head = "";

  beforeAll(() => {
    repo.write({
      "src/cart.ts": "export function total(prices: number[]) {\n  return prices.length;\n}\n",
      "src/app.ts": "import { total } from './cart';\n",
    });
    base = repo.commit("base");
    repo.write({
      // A changed signature isn't a new declaration; two new ones are.
      "src/cart.ts": [
        "export function total(prices: number[], discount = 0) {",
        "  return prices.length - discount;",
        "}",
        "export const formatTotal = (value: number) => `${value} €`;",
        "export class CartView {}",
        "function unusedHelper() {}",
        "export const functionsToRun = [total];",
        // Starts with "function", but declares nothing.
        "functionsToRun.push(total);",
        "",
      ].join("\n"),
      "src/app.ts": [
        "import { total, formatTotal } from './cart';",
        "console.log(formatTotal(total([1])));",
        "// formatTotalLater is another name",
        "",
      ].join("\n"),
      "src/view.ts": "import { CartView } from './cart';\nnew CartView();\n",
      "test/cart.test.ts": "function testOnly() {}\n",
      // A path with a colon.
      "src/a:b.ts": "functionsToRun.forEach((f) => f([]));\n",
    });
    head = repo.commit("head");
  });

  afterAll(() => repo.remove());

  it("are the lines naming each new function, class and exported constant, its declaration aside", async () => {
    const git = new Git(repo.dir);
    const { files: changed } = await collectDiff(git, base, head);
    const usages = await findUsages(git, head, changed);
    expect(
      usages.map(({ name, kind, path, line, count, files }) => ({ name, kind, path, line, count, files }))
    ).toEqual([
      { name: "formatTotal", kind: "function", path: "src/cart.ts", line: 4, count: 2, files: 1 },
      { name: "CartView", kind: "class", path: "src/cart.ts", line: 5, count: 2, files: 1 },
      { name: "unusedHelper", kind: "function", path: "src/cart.ts", line: 6, count: 0, files: 0 },
      // Named "function…", but a constant.
      { name: "functionsToRun", kind: "constant", path: "src/cart.ts", line: 7, count: 2, files: 2 },
    ]);
    expect(usages[1]?.places).toEqual([
      { path: "src/view.ts", line: 1 },
      { path: "src/view.ts", line: 2 },
    ]);
    expect(usages[3]?.places).toEqual([
      { path: "src/a:b.ts", line: 1 },
      { path: "src/cart.ts", line: 8 },
    ]);
  });

  it("fail when git can't search, rather than finding nothing", async () => {
    const git = new Git(repo.dir);
    const { files: changed } = await collectDiff(git, base, head);
    await expect(findUsages(git, "0".repeat(40), changed)).rejects.toThrow(/git grep/);
  });
});
