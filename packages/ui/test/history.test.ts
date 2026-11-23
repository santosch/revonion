import type { HistoryEntry } from "@revonion/schema";
import { describe, expect, it } from "vitest";
import { historyRows, standing } from "../src/model/history";

const person = (login: string) => ({ login, avatarUrl: "" });
const commit = (oid: string, at: string, login = "dev"): HistoryEntry => ({
  kind: "commit",
  oid,
  at,
  author: person(login),
});
const review = (
  id: string,
  at: string,
  verdict: Extract<HistoryEntry, { kind: "review" }>["verdict"],
  on: string,
  mine = false
): HistoryEntry => ({
  kind: "review",
  id,
  author: person(mine ? "me" : "other"),
  mine,
  verdict,
  at,
  url: `https://github.com/${id}`,
  commit: on,
  comments: 2,
  said: false,
});

const history: HistoryEntry[] = [
  commit("c1", "2026-11-20T10:00:00Z", "dev"),
  commit("c2", "2026-11-20T11:00:00Z", "bot"),
  { kind: "requested", at: "2026-11-20T11:05:00Z", by: person("dev"), reviewer: person("me") },
  { kind: "requested", at: "2026-11-20T11:05:00Z", by: person("dev"), reviewer: { team: "core" } },
  review("r1", "2026-11-20T12:00:00Z", "CHANGES_REQUESTED", "c2"),
  commit("c3", "2026-11-21T09:00:00Z"),
  review("r2", "2026-11-21T10:00:00Z", "APPROVED", "c3", true),
  review("r3", "2026-11-21T10:30:00Z", "COMMENTED", "c3", true),
  commit("c4", "2026-11-22T09:00:00Z"),
  commit("c5", "2026-11-22T10:00:00Z"),
];

describe("where the reviewer stands", () => {
  it("is their latest verdict, not a later review with comments only, and counts the commits since", () => {
    expect(standing(history, "c3")).toEqual({
      verdict: "APPROVED",
      at: "2026-11-21T10:00:00Z",
      url: "https://github.com/r2",
      commitsSince: 2,
      onReviewed: true,
    });
    expect(standing(history, "c5")?.onReviewed).toBe(false);
  });

  it("is nowhere before they reviewed", () => {
    expect(standing(history.slice(0, 6), "c3")).toBeNull();
  });
});

describe("the history's rows", () => {
  it("are commits in a row as one, split after the one reviewed here, and requests made together as one", () => {
    const rows = historyRows(history, "c3");
    expect(
      rows.map((r) =>
        r.kind === "commits"
          ? `${r.count} commits${r.reviewed ? " (reviewed)" : ""}${r.newer ? " (new)" : ""}`
          : r.kind === "requested"
            ? `asked ${r.reviewers.length}`
            : r.kind
      )
    ).toEqual(["2 commits", "asked 2", "review", "1 commits (reviewed)", "review", "review", "2 commits (new)"]);
    expect(rows[0]).toMatchObject({ authors: [person("dev"), person("bot")] });
  });

  it("show nothing as new when the commit reviewed here isn't in the history", () => {
    expect(historyRows(history, "gone").some((r) => r.kind === "commits" && r.newer)).toBe(false);
  });
});
