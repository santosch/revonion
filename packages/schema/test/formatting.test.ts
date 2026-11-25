import { describe, expect, it } from "vitest";
import { isFormattingOnly } from "../src/formatting.ts";

/** A hunk from its removed and added lines, with context lines given as " x". */
const hunk = (...lines: string[]) => ({ patch: lines.join("\n") });
const ts = (...lines: string[]) => isFormattingOnly(hunk(...lines), "src/a.ts");

describe("hunks that only reformat", () => {
  it("are changes in the amount of whitespace, indentation and blank lines", () => {
    expect(ts("-  const a  = 1;", "+    const a = 1;")).toBe(true);
    expect(ts(" function f() {", "+", "   return 1;", " }")).toBe(true);
    expect(ts("-x;", "\\ No newline at end of file", "+x;")).toBe(true);
  });

  it("are arguments, arrays and objects wrapped onto lines, with a trailing comma", () => {
    expect(ts("-foo(a, b);", "+foo(", "+  a,", "+  b,", "+);")).toBe(true);
    expect(ts("-const x = [1, 2];", "+const x = [", "+  1,", "+  2,", "+];")).toBe(true);
    expect(ts("-const o = { a: 1, b: 2 };", "+const o = {", "+  a: 1,", "+  b: 2,", "+};")).toBe(true);
  });

  it("are chained calls, assignments and conditions broken onto lines", () => {
    expect(ts("-const r = list.filter(f).map(g);", "+const r = list", "+  .filter(f)", "+  .map(g);")).toBe(true);
    expect(ts("-const value = compute(a);", "+const value =", "+  compute(a);")).toBe(true);
    expect(ts("-if (a && b) go();", "+if (", "+  a &&", "+  b", "+) go();")).toBe(true);
    expect(ts("-const v = a ? b : c;", "+const v = a", "+  ? b", "+  : c;")).toBe(true);
  });

  it("aren't changes to code, however small", () => {
    expect(ts("-const a = 1;", "+const a = 2;")).toBe(false);
    expect(ts("-a b", "+ab")).toBe(false);
    expect(ts("-foo(a, b)", "+foo(a, b, c)")).toBe(false);
    expect(ts("-x = [a,,]", "+x = [a,]")).toBe(false);
    expect(ts(" context only")).toBe(false);
  });

  it("aren't whitespace inside a string on the line", () => {
    expect(ts('-log("a  b");', '+log("a b");')).toBe(false);
    expect(ts("-x = 'a b';", "+x = 'ab';")).toBe(false);
    expect(ts('-  log("a  b");', '+log("a  b");')).toBe(true);
  });

  it("aren't the trailing comma of a tuple with one item", () => {
    const rs = (...lines: string[]) => isFormattingOnly(hunk(...lines), "src/main.rs");
    expect(rs("-let t = (", "-  x,", "-);", "+let t = (x);")).toBe(false);
    expect(rs("-let t = (x, y);", "+let t = (", "+  x,", "+  y,", "+);")).toBe(true);
    expect(rs("-let v = vec![", "-  x,", "-];", "+let v = vec![x];")).toBe(true);
    // Elsewhere, a call with one argument wrapped onto its own line is only formatting.
    expect(ts("-foo(someLongArgument);", "+foo(", "+  someLongArgument,", "+);")).toBe(true);
  });

  it("are, outside JavaScript, not kept from folding by a `${` in a string", () => {
    const kts = (...lines: string[]) => isFormattingOnly(hunk(...lines), "build.gradle.kts");
    expect(kts(' val msg = "${name}"', "-    println(msg)", "+  println(msg)")).toBe(true);
  });

  it("aren't line breaks that might mean something", () => {
    // A return on its own line returns nothing (automatic semicolons).
    expect(ts("-return value;", "+return", "+value;")).toBe(false);
    // A comment would swallow what the joined line brings along.
    expect(ts("-foo(a, b);", "+foo(a, // first,", "+b);")).toBe(false);
  });

  it("aren't in languages where whitespace means something, nor inside multi-line strings", () => {
    expect(isFormattingOnly(hunk("-  a: 1", "+    a: 1"), "config.yaml")).toBe(false);
    expect(isFormattingOnly(hunk("-    x = 1", "+  x = 1"), "app.py")).toBe(false);
    expect(ts("-const q = `select", "+const q = `select  ")).toBe(false);
    // Inside a template string that started above the changed lines.
    expect(ts(" const q = `", "-    select a", "+  select a", " `;")).toBe(false);
    expect(ts("-  where id = ${id}", "+    where id = ${id}")).toBe(false);
    // A trailing comma isn't allowed in JSON.
    expect(isFormattingOnly(hunk("-[1, 2]", "+[", "+  1,", "+  2,", "+]"), "data.json")).toBe(false);
    expect(isFormattingOnly(hunk("-[1, 2]", "+[", "+  1,", "+  2", "+]"), "data.json")).toBe(true);
  });
});
