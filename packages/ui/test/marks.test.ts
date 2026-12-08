import type { CodeFacts } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { factFits, fileFacts } from "../src/code/code-facts";
import { decorate, nameOnLine } from "../src/code/marks";

type Piece = { content: string; style: string };
/** A decorated line as text: wrapped stretches in [brackets], inserts as <…>, tokens as `style:text`. */
const render = (pieces: Piece[], marks: [number, number][], inserts: [number, string][] = []) =>
  (
    decorate(
      pieces,
      marks.map(([start, end]) => ({ start, end, wrap: (content) => `[${content as string}]` })),
      inserts.map(([at, text]) => ({ at, node: () => `<${text}>` })),
      (part) => part.map((p) => `${p.style}:${p.content}`).join("|")
    ) as string[]
  ).join("");

describe("a declared name on its line", () => {
  it("is found as a whole word, not inside another name", () => {
    expect(nameOnLine("export const useApiKey = useApi(key);", "useApi")).toEqual({ start: 25, end: 31 });
    expect(nameOnLine("function $get() {}", "$get")).toEqual({ start: 9, end: 13 });
    expect(nameOnLine("const other = 1;", "useApi")).toBeNull();
  });
});

describe("a decorated line", () => {
  const tokens: Piece[] = [
    { content: "export const ", style: "kw" },
    { content: "total", style: "name" },
    { content: " = sum(a);", style: "plain" },
  ];

  it("wraps stretches, keeping each token's look, and cuts tokens across their edges", () => {
    expect(render(tokens, [[13, 18]])).toBe("kw:export const [name:total]plain: = sum(a);");
    expect(render(tokens, [[21, 24]])).toBe("kw:export const |name:total|plain: = [plain:sum]plain:(a);");
  });

  it("puts inserts between characters, after a stretch they follow", () => {
    expect(render(tokens, [[13, 18]], [[18, ": number"]])).toBe(
      "kw:export const [name:total]<: number>plain: = sum(a);"
    );
    expect(render(tokens, [], [[28, "!"]])).toBe("kw:export const |name:total|plain: = sum(a);<!>");
  });

  it("leaves out a stretch that overlaps one before it", () => {
    expect(
      render(tokens, [
        [13, 18],
        [15, 20],
      ])
    ).toBe("kw:export const [name:total]plain: = sum(a);");
  });
});

describe("what a language server knew about a file", () => {
  const facts: CodeFacts = {
    servers: ["tsrs 0.21.0"],
    hovers: ["```typescript\nconst total: number\n```"],
    definitions: [{ path: "src/sum.ts", line: 3, column: 16 }],
    sources: [],
    files: [
      {
        path: "src/cart.ts",
        names: [
          [4, 13, 5, 0, -1],
          [4, 21, 3, -1, 0],
        ],
        inlays: [[4, 18, ": number"]],
      },
    ],
  };

  it("is there by line: names with their hover and declaration, and inferred types", () => {
    const file = fileFacts(facts, "src/cart.ts")!;
    expect(file.names.get(4)).toEqual([
      { column: 13, length: 5, hover: "```typescript\nconst total: number\n```", definition: null },
      { column: 21, length: 3, hover: null, definition: { path: "src/sum.ts", line: 3, column: 16 } },
    ]);
    expect(file.inlays.get(4)).toEqual([{ column: 18, text: ": number" }]);
    expect(fileFacts(facts, "src/other.ts")).toBeNull();
    expect(fileFacts(undefined, "src/cart.ts")).toBeNull();
  });

  it("counts only where its name stands on the line", () => {
    expect(factFits("export const total = sum(a);", { column: 13, length: 5 })).toBe(true);
    expect(factFits("export const total = sum(a);", { column: 12, length: 5 })).toBe(false);
  });
});
