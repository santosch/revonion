import { describe, expect, it } from "vitest";
import { areaOf } from "../src/analyzer.ts";
import { diffManifests } from "../src/dependencies.ts";
import {
  embedScreenshots,
  evidenceFromCheckRun,
  evidenceFromStatus,
  imageLinks,
  parseRemote,
  screenshotsFrom,
  type GitHubSource,
} from "../src/github.ts";

describe("parseRemote", () => {
  it.each([
    ["https://github.com/santosch/onion-review.git", { owner: "santosch", repo: "onion-review" }],
    ["git@github.com:santosch/onion-review.git", { owner: "santosch", repo: "onion-review" }],
    ["https://github.com/acme/shop", { owner: "acme", repo: "shop" }],
    ["https://gitlab.com/acme/shop.git", null],
  ])("%s", (url, expected) => {
    expect(parseRemote(url)).toEqual(expected);
  });
});

describe("the description's images", () => {
  const attachment = "https://github.com/user-attachments/assets/746d5031-a64c-48fd-9f6a-5c43457e5724";
  const outside = "https://example.com/shot.png";

  it("are downloaded from where GitHub's rendered description serves them", () => {
    const html = [
      `<p><a href="x"><img src="https://private-user-images.githubusercontent.com/1/2-746d5031-a64c-48fd-9f6a-5c43457e5724.png?jwt=a.b&amp;c=d" alt="image"></a></p>`,
      `<img src="https://camo.githubusercontent.com/abc" data-canonical-src="${outside}">`,
    ].join("");
    // An image GitHub didn't render (e.g. in an HTML comment) isn't downloaded at all.
    expect(imageLinks(html, [attachment, outside, "http://169.254.169.254/latest.png"])).toEqual(
      new Map([
        [
          attachment,
          "https://private-user-images.githubusercontent.com/1/2-746d5031-a64c-48fd-9f6a-5c43457e5724.png?jwt=a.b&c=d",
        ],
        [outside, "https://camo.githubusercontent.com/abc"],
      ])
    );
    // Nor one the rendered description serves from somewhere other than GitHub.
    expect(imageLinks(`<img src="${outside}">`, [outside])).toEqual(new Map());
  });

  it("are embedded, linking to where they came from; the others stay links", async () => {
    const github = {
      images: async () => new Map([[attachment, { type: "image/png", data: new Uint8Array([1, 2, 3]) }]]),
    } as unknown as GitHubSource;
    const shots = screenshotsFrom(`![a](${attachment}) ![b](${outside})`);
    const { screenshots, missing } = await embedScreenshots(shots, github, { owner: "o", repo: "r", number: 1 });
    expect(screenshots[0]).toMatchObject({ url: "data:image/png;base64,AQID", source: attachment });
    expect(screenshots[1]).toEqual(shots[1]);
    expect(missing).toBe(1);
  });
});

describe("screenshotsFrom", () => {
  it("finds Markdown and HTML images with web URLs, once each", () => {
    const body = [
      "![Order page](https://github.com/user-attachments/assets/a.png)",
      '<img width="600" alt="Dark mode" src="https://github.com/user-attachments/assets/b.png">',
      "![again](https://github.com/user-attachments/assets/a.png)",
      "![local](./not-a-web-url.png)",
      '<img src="javascript:alert(1)">',
    ].join("\n");
    expect(screenshotsFrom(body)).toEqual([
      {
        kind: "screenshot",
        id: "screenshot-1",
        url: "https://github.com/user-attachments/assets/a.png",
        alt: "Order page",
      },
      {
        kind: "screenshot",
        id: "screenshot-2",
        url: "https://github.com/user-attachments/assets/b.png",
        alt: "Dark mode",
      },
    ]);
  });
});

describe("CI evidence", () => {
  const run = (status: string, conclusion: string | null) => ({
    name: "test",
    status,
    conclusion,
    html_url: "https://github.com/acme/shop/actions/runs/1",
    output: { title: "214 passed", summary: null },
  });

  it("maps check runs to pass, fail, pending and neutral", () => {
    expect(evidenceFromCheckRun(run("completed", "success"), 0).status).toBe("pass");
    expect(evidenceFromCheckRun(run("completed", "timed_out"), 0).status).toBe("fail");
    expect(evidenceFromCheckRun(run("in_progress", null), 0).status).toBe("pending");
    expect(evidenceFromCheckRun(run("completed", "skipped"), 0).status).toBe("neutral");
    expect(evidenceFromCheckRun(run("completed", "success"), 2)).toMatchObject({
      id: "check-3",
      kind: "ci-check",
      summary: "214 passed",
      url: "https://github.com/acme/shop/actions/runs/1",
    });
  });

  it("drops status links that aren't web URLs", () => {
    const evidence = evidenceFromStatus(
      { context: "deploy", state: "error", description: null, target_url: "javascript:x" },
      0
    );
    expect(evidence).toEqual({ id: "status-1", kind: "ci-check", title: "deploy", status: "fail", groupIds: [] });
  });
});

describe("diffManifests", () => {
  it("finds added, removed, upgraded and downgraded dependencies per section", () => {
    const before = JSON.stringify({
      dependencies: { react: "^18.3.1", zod: "^4.1.0", lodash: "^4.17.21" },
      devDependencies: { vitest: "^5.0.5" },
    });
    const after = JSON.stringify({
      dependencies: { "react": "^19.3.1", "zod": "^4.0.0", "pdf-lib": "^1.17.1" },
      devDependencies: { vitest: "^5.0.5" },
    });
    expect(diffManifests(before, after)).toEqual([
      { name: "lodash", ecosystem: "npm", change: "removed", from: "^4.17.21" },
      { name: "pdf-lib", ecosystem: "npm", change: "added", to: "^1.17.1" },
      { name: "react", ecosystem: "npm", change: "upgraded", from: "^18.3.1", to: "^19.3.1" },
      { name: "zod", ecosystem: "npm", change: "downgraded", from: "^4.1.0", to: "^4.0.0" },
    ]);
  });

  it("treats a new or unreadable manifest as empty", () => {
    expect(diffManifests(null, '{"dependencies":{"a":"1"}}')).toEqual([
      { name: "a", ecosystem: "npm", change: "added", to: "1" },
    ]);
    expect(diffManifests("not json", null)).toEqual([]);
  });
});

describe("areaOf", () => {
  it.each([
    ["src/api/orders/invoice.ts", "src/api"],
    ["src/api/orders/__tests__/invoice.test.ts", "src/api"],
    ["packages/ui/test/model.test.ts", "packages/ui"],
    ["test/retry.ts", "test"],
    ["package.json", "(root)"],
  ])("%s → %s", (path, area) => {
    expect(areaOf(path)).toBe(area);
  });
});
