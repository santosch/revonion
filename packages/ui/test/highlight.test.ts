import { describe, expect, it, vi } from "vitest";
import { tokenize, tokenizeDiff, type Token } from "../src/highlight/highlighter";
import { tokenizeCode } from "../src/highlight/tokenizer";
import { parsePatch } from "../src/model/diff";

// Tests have no Web Worker: the worker's work runs here.
vi.mock("../src/highlight/worker-client", () => ({
  tokenizeInWorker: (code: string, lang: Parameters<typeof tokenizeCode>[1]) => tokenizeCode(code, lang),
  hurry: () => undefined,
}));

// A hunk that starts in the middle of a JSDoc comment: on its own, the highlighter can't know
// a comment is open and colours words like "this", "of" and "in" as keywords.
const before = `export interface Options {
  /**
  Retry the request.
  If the request fails, Ky retries it.
  */
  retry?: number;
}
`;
const after = `export interface Options {
  /**
  Retry the request.
  If the request fails in any of these cases, this option decides.
  */
  retry?: number;
}
`;
const hunk = {
  id: "h-1",
  oldStart: 3,
  oldLines: 4,
  newStart: 3,
  newLines: 4,
  patch: [
    "   Retry the request.",
    "-  If the request fails, Ky retries it.",
    "+  If the request fails in any of these cases, this option decides.",
    "   */",
    "   retry?: number;",
  ].join("\n"),
  role: "code" as const,
};

const colours = (line: Token[] | undefined) =>
  new Set((line ?? []).filter((t) => t.content.trim()).map((t) => t.style?.["--shiki-light"]));

describe("tokenizeDiff", () => {
  it("highlights a hunk that starts inside a comment as a comment, using the whole file", async () => {
    const lines = parsePatch(hunk);
    const tokens = await tokenizeDiff({ baseContent: before, headContent: after }, lines, "typescript");

    // Every line up to the end of the comment is one colour: the comment colour.
    for (const i of [0, 1, 2, 3]) expect(colours(tokens?.[i]).size).toBe(1);
    // Removed lines come from the old file, added ones from the new file.
    expect(tokens?.[1]?.map((t) => t.content).join("")).toBe(lines[1]!.text);
    expect(tokens?.[2]?.map((t) => t.content).join("")).toBe(lines[2]!.text);
    // After the comment, code is code again.
    expect(colours(tokens?.[4]).size).toBeGreaterThan(1);
  });

  it("shows the bug it fixes: without the file, the comment is coloured as code", async () => {
    const lines = parsePatch(hunk);
    const alone = await tokenize(lines.map((l) => l.text).join("\n"), "typescript");
    expect(colours(alone?.[2]).size).toBeGreaterThan(1);
  });

  it("without file content, tokenizes each side of the hunk on its own", async () => {
    // Old and new line mixed would put the new declaration inside the old one's braces.
    const rename = {
      id: "h-2",
      oldStart: 1,
      oldLines: 2,
      newStart: 1,
      newLines: 2,
      patch: ["-export interface OrderDTO {", "+export interface OrderRecord {", "   id: number;"].join("\n"),
      role: "code" as const,
    };
    const lines = parsePatch(rename);
    const tokens = await tokenizeDiff({}, lines, "typescript");
    const keyword = (line: Token[] | undefined) =>
      line?.find((t) => t.content === "interface")?.style?.["--shiki-light"];
    expect(keyword(tokens?.[1])).toBeDefined();
    expect(keyword(tokens?.[1])).toBe(keyword(tokens?.[0]));
  });

  it("falls back to the hunk alone when there is no file content", async () => {
    const lines = parsePatch(hunk);
    const tokens = await tokenizeDiff({}, lines, "typescript");
    expect(tokens).toHaveLength(lines.length);
    expect(tokens?.[2]?.map((t) => t.content).join("")).toBe(lines[2]!.text);
  });

  it("falls back per line when the file content doesn't match the diff", async () => {
    const lines = parsePatch(hunk);
    const tokens = await tokenizeDiff({ baseContent: before, headContent: "something else\n" }, lines, "typescript");
    expect(tokens?.map((line) => line.map((t) => t.content).join(""))).toEqual(lines.map((l) => l.text));
  });
});
