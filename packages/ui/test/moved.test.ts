import { describe, expect, it } from "vitest";
import type { CodeLine } from "../src/model/diff";
import { movedChanges } from "../src/model/moved";

const removed = (texts: string[]): CodeLine[] => texts.map((text, i) => ({ kind: "del", oldNo: 20 + i, text }));
const added = (texts: string[]): CodeLine[] => texts.map((text, i) => ({ kind: "add", newNo: 5 + i, text }));

describe("moved code's own diff", () => {
  it("keeps what came as it was as context, and shows what changed on the way", () => {
    const changes = movedChanges(
      removed(["const a = 1;", "  const b = user.clientId;", "return a + b;"]),
      added(["  const a = 1;", "const b = clientId;", "return a + b;"]),
      "src/old.ts",
      "src/new.ts"
    );
    expect(changes?.map((l) => `${l.kind} ${l.newNo ?? ""} ${l.text.trim()}`)).toEqual([
      "ctx 5 const a = 1;",
      "del  const b = user.clientId;",
      "add 6 const b = clientId;",
      "ctx 7 return a + b;",
    ]);
    // A removed line from elsewhere has no number here, and a key of its own.
    expect(changes?.find((l) => l.kind === "del")?.key).toBe("moved:src/old.ts:21");
  });
});
