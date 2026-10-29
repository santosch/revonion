import { parseBundle, type ReviewBundle } from "@onion-review/schema";
import { describe, expect, it } from "vitest";
import { demoBundle } from "../demo/demo-bundle";
import { emptyAnswers, progress, visitGroup } from "../src/model/answers";
import { buildModel } from "../src/model/review-model";
import { filesOf, seenState, toMarkViewed } from "../src/model/viewed";

const now = new Date("2026-10-29T10:00:00.000Z");

/** The demo, with one file's changes split across two groups. */
function split(): { bundle: ReviewBundle; path: string; first: string; second: string } {
  const parsed = parseBundle(demoBundle);
  if (!parsed.ok) throw new Error(parsed.error);
  const bundle = parsed.value;
  const file = bundle.files.find((f) => f.hunks.length >= 2)!;
  const [, moved] = file.hunks;
  const owner = bundle.groups.find((g) => g.hunkIds.includes(moved!.id))!;
  const other = bundle.groups.find((g) => g !== owner && g.triage.level !== "verified-harmless")!;
  owner.hunkIds = owner.hunkIds.filter((id) => id !== moved!.id);
  other.hunkIds.push(moved!.id);
  return { bundle, path: file.path, first: owner.id, second: other.id };
}

describe("viewed files and groups", () => {
  it("ticks a file on GitHub only once every group with changes in it is done", () => {
    const { bundle, path, first, second } = split();
    const model = buildModel(bundle);
    const none = new Set<string>();

    const afterFirst = visitGroup(emptyAnswers(bundle), first, "reviewed", now);
    expect(toMarkViewed(model, afterFirst, none)).not.toContain(path);

    const afterBoth = visitGroup(afterFirst, second, "skimmed", now);
    expect(toMarkViewed(model, afterBoth, none)).toContain(path);
    // Already viewed on GitHub: nothing to do.
    expect(toMarkViewed(model, afterBoth, new Set([path]))).not.toContain(path);
  });

  it("never unticks anything: an unmarked group's files just aren't marked", () => {
    const { bundle, first } = split();
    const model = buildModel(bundle);
    const unmarked = visitGroup(visitGroup(emptyAnswers(bundle), first, "reviewed", now), first, null, now);
    expect(toMarkViewed(model, unmarked, new Set())).toEqual([]);
  });

  it("counts a group as seen when all its files are viewed on GitHub, and only then", () => {
    const { bundle, path, first, second } = split();
    const model = buildModel(bundle);
    const answers = emptyAnswers(bundle);
    const firstGroup = model.groupById.get(first)!;
    const allOfFirst = new Set(filesOf(model, firstGroup));
    expect(seenState(model, answers, allOfFirst, firstGroup)).toBe("viewed-on-github");
    // The shared file alone doesn't make the other group seen.
    expect(seenState(model, answers, new Set([path]), model.groupById.get(second)!)).toBeUndefined();
    // Marked here wins over GitHub.
    expect(seenState(model, visitGroup(answers, first, "skimmed", now), allOfFirst, firstGroup)).toBe("skimmed");

    const seen = (id: string) => seenState(model, answers, allOfFirst, model.groupById.get(id)!) !== undefined;
    expect(progress(model, answers, seen).groups.visited).toBe(1);
    expect(progress(model, answers).groups.visited).toBe(0);
  });
});
