import type { FileChange, Hunk } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { asideOf } from "../src/model/aside";

const hunk = (role: Hunk["role"]): Hunk => ({
  id: `h-${role}`,
  oldStart: 1,
  oldLines: 0,
  newStart: 1,
  newLines: 1,
  patch: "+x",
  role,
});
const file = (path: string): FileChange => ({
  path,
  status: "modified",
  additions: 1,
  deletions: 0,
  binary: false,
  hunks: [],
});

describe("files there is little to read in", () => {
  it("are tests, translations, generated files and lockfiles; code, and a mix with code, is read", () => {
    expect(asideOf(file("src/a.test.ts"), [hunk("test")])).toBe("tests");
    expect(asideOf(file("src/x/translations.ts"), [hunk("translation")])).toBe("translations");
    // A review made before translations had a role: known by the path.
    expect(asideOf(file("src/x/translations.ts"), [hunk("code")])).toBe("translations");
    expect(asideOf(file("src/a.ts"), [hunk("code")])).toBeNull();
    expect(asideOf(file("src/a.ts"), [hunk("test"), hunk("code")])).toBeNull();
    expect(asideOf(file("package.json"), [hunk("config")])).toBeNull();
    const rewrap = { ...hunk("code"), patch: "-foo(a, b);\n+foo(\n+  a,\n+  b,\n+);" };
    expect(asideOf(file("src/a.ts"), [rewrap])).toBe("formatting only");
    expect(asideOf(file("src/a.ts"), [rewrap, hunk("code")])).toBeNull();
  });
});
