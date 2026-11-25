import { describe, expect, it } from "vitest";
import type { FileChange } from "../src/bundle.ts";
import { movedBlocks } from "../src/moves.ts";

const body = [
  "export function total(items: Item[], discount: number): number {",
  "  const prices = items.map((item) => item.price * item.count);",
  "  const reduced = prices.map((price) => price * (1 - discount));",
  "  const rounded = reduced.map((price) => Math.round(price * 100) / 100);",
  "  return rounded.reduce((sum, price) => sum + price, 0);",
  "}",
];

/** A file with one hunk from its patch lines, starting at line 10 on both sides. */
const file = (path: string, id: string, lines: string[]): FileChange => ({
  path,
  status: "modified",
  binary: false,
  additions: lines.filter((l) => l.startsWith("+")).length,
  deletions: lines.filter((l) => l.startsWith("-")).length,
  hunks: [
    {
      id,
      oldStart: 10,
      oldLines: lines.filter((l) => !l.startsWith("+")).length,
      newStart: 10,
      newLines: lines.filter((l) => !l.startsWith("-")).length,
      patch: lines.join("\n"),
      role: "code",
    },
  ],
});

describe("moved code", () => {
  it("is removed lines that come back in another file, indentation aside", () => {
    const moves = movedBlocks([
      file("src/cart.ts", "h1", [" import x;", ...body.map((l) => `-${l}`), " const y = 1;"]),
      file("src/total.ts", "h2", [" // totals", "+", ...body.map((l) => `+  ${l}`)]),
    ]);
    expect(moves).toEqual([
      {
        from: { path: "src/cart.ts", hunkId: "h1", start: 11, end: 16 },
        to: { path: "src/total.ts", hunkId: "h2", start: 12, end: 17 },
        changed: 0,
      },
    ]);
  });

  it("counts a line that moved into or out of a block where indentation means something", () => {
    const py = [
      "def total(items, discount):",
      "    prices = [item.price * item.count for item in items]",
      "    if discount:",
      "        prices = [price * (1 - discount) for price in prices]",
      "    return round(sum(prices), 2)",
    ];
    // The whole function one level deeper (into a class): as it was.
    const [deeper] = movedBlocks([
      file("billing/cart.py", "h1", [" import x", ...py.map((l) => `-${l}`)]),
      file("billing/total.py", "h2", [" class Totals:", ...py.map((l) => `+    ${l}`)]),
    ]);
    expect(deeper?.changed).toBe(0);
    // Removed after other code: its `def` line is part of the move all the same.
    const [afterOther] = movedBlocks([
      file("billing/cart.py", "h1", [
        " import x",
        "-def other_helper(value):",
        "-        return value * 2",
        ...py.map((l) => `-${l}`),
      ]),
      file("billing/total.py", "h2", [" # totals", ...py.map((l) => `+${l}`)]),
    ]);
    expect(afterOther).toMatchObject({ from: { start: 13, end: 17 }, to: { start: 11, end: 15 }, changed: 0 });
    // The discount applied always, out of its `if` (line 14): not part of what moved unchanged.
    const [outOfIf] = movedBlocks([
      file("billing/cart.py", "h1", [" import x", ...py.map((l) => `-${l}`)]),
      file("billing/total.py", "h2", [" # totals", ...py.map((l, i) => (i === 3 ? `+${l.slice(4)}` : `+${l}`))]),
    ]);
    expect(outOfIf).toBeDefined();
    const covers = outOfIf!.to.start <= 14 && outOfIf!.to.end >= 14;
    expect(covers ? outOfIf!.changed : 1).toBeGreaterThan(0);
  });

  it("counts the lines changed on the way", () => {
    const edited = body.map((l, i) => (i === 2 ? "+  return prices.reduce((a, b) => a + b, 0);" : `+${l}`));
    const [move] = movedBlocks([
      file("src/cart.ts", "h1", [" import x;", ...body.map((l) => `-${l}`)]),
      file("src/total.ts", "h2", [" // totals", ...edited]),
    ]);
    expect(move?.changed).toBe(2);
  });

  it("isn't a line changed in place, nor boilerplate that happens to be removed and added", () => {
    expect(movedBlocks([file("src/a.ts", "h1", [...body.map((l) => `-${l}`), ...body.map((l) => `+${l};`)])])).toEqual(
      []
    );
    const tags = ["</Mail.Text>", "<Mail.Text", "style={{"];
    const boilerplate = [...tags, ...tags, ...tags];
    expect(
      movedBlocks([
        file(
          "src/a.tsx",
          "h1",
          boilerplate.map((l) => `-${l}`)
        ),
        file(
          "src/b.tsx",
          "h2",
          tags.map((l) => `+${l}`)
        ),
      ])
    ).toEqual([]);
  });
});
