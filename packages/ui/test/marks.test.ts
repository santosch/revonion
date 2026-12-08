import { describe, expect, it } from "vitest";
import { cutAt, nameOnLine } from "../src/code/marks";

describe("a declared name on its line", () => {
  it("is found as a whole word, not inside another name", () => {
    expect(nameOnLine("export const useApiKey = useApi(key);", "useApi")).toEqual({ start: 25, end: 31 });
    expect(nameOnLine("function $get() {}", "$get")).toEqual({ start: 9, end: 13 });
    expect(nameOnLine("const other = 1;", "useApi")).toBeNull();
  });

  it("cuts the line's tokens around it, keeping each token's look", () => {
    const tokens = [
      { content: "export const ", style: "keyword" },
      { content: "GOOGLE_API_KEY", style: "constant" },
      { content: " = 1;", style: "plain" },
    ];
    expect(cutAt(tokens, { start: 13, end: 27 })).toEqual([
      [{ content: "export const ", style: "keyword" }],
      [{ content: "GOOGLE_API_KEY", style: "constant" }],
      [{ content: " = 1;", style: "plain" }],
    ]);
    // A token across the edges is cut in two.
    expect(cutAt([{ content: "const fooBar = 1;", style: "plain" }], { start: 6, end: 12 })).toEqual([
      [{ content: "const ", style: "plain" }],
      [{ content: "fooBar", style: "plain" }],
      [{ content: " = 1;", style: "plain" }],
    ]);
  });
});
