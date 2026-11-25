import { describe, expect, it } from "vitest";
import { newer, Updates } from "../src/updates.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fetch that answers from a table of URL parts, and counts its calls. */
function fakeFetch(answers: [string, () => Response][]) {
  const calls: string[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : input.toString();
    calls.push(url);
    const answer = answers.find(([part]) => url.includes(part));
    if (!answer) throw new Error(`unexpected ${url}`);
    return answer[1]();
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const commit = (sha: string, title: string, date: string) => ({
  sha,
  html_url: `https://github.com/santosch/onion-review/commit/${sha}`,
  commit: { message: `${title}\n\nmore`, committer: { date } },
});

const checkout = {
  kind: "checkout",
  root: "/src/revonion",
  branch: "main",
  commit: "aaa",
  date: "2026-11-01T10:00:00Z",
} as const;

describe("whether a newer Revonion is out", () => {
  it("is, for a checkout, how many commits GitHub's main has that it hasn't, and the newest of them", async () => {
    const { fetch, calls } = fakeFetch([
      ["/compare/aaa...main", () => json(200, { ahead_by: 400, commits: [commit("bbb", "Oldest", "2026-11-02")] })],
      [
        "/commits?sha=main",
        () => json(200, [commit("zzz", "Newest", "2026-11-25T10:00:00Z"), commit("yyy", "Before", "2026-11-24")]),
      ],
    ]);
    const status = await new Updates({ install: checkout, token: "t", fetch }).status();
    expect(status).toMatchObject({
      install: "checkout",
      available: true,
      behind: 400,
      latest: { commit: "zzz", date: "2026-11-25T10:00:00Z" },
      where: "/src/revonion",
    });
    expect(status.changes?.map((c) => c.title)).toEqual(["Newest", "Before"]);
    expect(calls[1]).toContain("per_page=5");
    expect(status.steps).toEqual(["git pull", "pnpm install", "pnpm build", "pnpm revonion stop"]);
  });

  it("is up to date for a checkout main has nothing more than", async () => {
    const { fetch, calls } = fakeFetch([["/compare/aaa...main", () => json(200, { ahead_by: 0, commits: [] })]]);
    const status = await new Updates({ install: checkout, token: "t", fetch }).status();
    expect(status).toMatchObject({ available: false, behind: 0, latest: { commit: "aaa" } });
    expect(calls).toHaveLength(1);
  });

  it("switches a checkout on another branch to main before pulling", async () => {
    const { fetch } = fakeFetch([["/compare/", () => json(200, { ahead_by: 0, commits: [] })]]);
    const status = await new Updates({ install: { ...checkout, branch: "my-fix" }, fetch }).status();
    expect(status.steps.slice(0, 2)).toEqual(["git switch main", "git pull"]);
  });

  it("can't be told for a checkout with commits GitHub doesn't have, but says what's newest", async () => {
    const { fetch } = fakeFetch([
      ["/compare/", () => json(404, { message: "Not Found" })],
      ["/commits/main", () => json(200, commit("ccc", "Newer", "2026-11-03T10:00:00Z"))],
    ]);
    const status = await new Updates({ install: checkout, token: "t", fetch }).status();
    expect(status.available).toBeNull();
    expect(status.latest?.commit).toBe("ccc");
    expect(status.error).toMatch(/isn't on GitHub/);
  });

  it("is, for the npm package, a newer latest version on npm", async () => {
    const { fetch } = fakeFetch([["registry.npmjs.org/revonion/latest", () => json(200, { version: "1.3.0" })]]);
    const status = await new Updates({ install: { kind: "package", version: "1.2.9" }, fetch }).status();
    expect(status).toMatchObject({ install: "package", available: true, latest: { version: "1.3.0" } });
    expect(status.steps[0]).toBe("npm install -g revonion@latest");
  });

  it("is asked once for a while, unless asked to check now; a failure says why", async () => {
    let now = 0;
    let up = false;
    const { fetch, calls } = fakeFetch([
      [
        "registry",
        () => {
          if (!up) throw new Error("offline");
          return json(200, { version: "1.0.0" });
        },
      ],
    ]);
    const updates = new Updates({ install: { kind: "package", version: "1.0.0" }, fetch, now: () => now });
    expect((await updates.status()).error).toBe("npm can't be reached: offline");
    up = true;
    // A failure is tried again soon, an answer kept for hours.
    now = 11 * 60 * 1000;
    expect((await updates.status()).available).toBe(false);
    now += 60 * 60 * 1000;
    await updates.status();
    expect(calls).toHaveLength(2);
    await updates.status(true);
    expect(calls).toHaveLength(3);
  });

  it("compares versions by their numbers, a pre-release before its release", () => {
    expect(newer("1.10.0", "1.9.3")).toBe(true);
    expect(newer("1.0.0", "1.0.0")).toBe(false);
    expect(newer("1.0.0", "1.0.0-beta.2")).toBe(true);
    expect(newer("1.0.0-beta.2", "1.0.0")).toBe(false);
    expect(newer("0.9.0", "1.0.0")).toBe(false);
    expect(newer("1.0.0-beta.10", "1.0.0-beta.9")).toBe(true);
    expect(newer("1.0.0-rc-2", "1.0.0-rc-1")).toBe(true);
    expect(newer("1.0.0-beta", "1.0.0-alpha.3")).toBe(true);
    expect(newer("1.0.0-alpha.1", "1.0.0-alpha")).toBe(true);
    expect(newer("1.0.0-alpha", "1.0.0-alpha.1")).toBe(false);
  });
});
