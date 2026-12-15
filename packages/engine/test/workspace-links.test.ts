import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { linkWorkspacePackages } from "../src/code-facts/workspace.ts";

const roots: string[] = [];
function checkout(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "revonion-workspace-"));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("a checkout's own packages", () => {
  it("are linked by name from pnpm-workspace.yaml, and unlinked again", async () => {
    const root = checkout({
      "pnpm-workspace.yaml":
        "confirmModulesPurge: false\npackages:\n  - Api\n  - 'libs/*' # every lib\n  - '!libs/old'\nother: 1\n",
      "Api/package.json": JSON.stringify({ name: "api" }),
      "libs/utils/package.json": JSON.stringify({ name: "@acme/utils" }),
      "libs/broken/package.json": "{",
    });
    const undo = await linkWorkspacePackages(root);
    expect(readlinkSync(join(root, "node_modules/@acme/utils"))).toBe(join(root, "libs/utils"));
    expect(readlinkSync(join(root, "node_modules/api"))).toBe(join(root, "Api"));
    await undo();
    expect(existsSync(join(root, "node_modules"))).toBe(false);
    expect(existsSync(join(root, "libs/utils/package.json"))).toBe(true);
  });

  it("are linked from package.json workspaces, never outside the checkout", async () => {
    const root = checkout({
      "package.json": JSON.stringify({ workspaces: { packages: ["packages/**", "../elsewhere"] } }),
      "packages/a/package.json": JSON.stringify({ name: "a" }),
    });
    const undo = await linkWorkspacePackages(root);
    expect(readlinkSync(join(root, "node_modules/a"))).toBe(join(root, "packages/a"));
    await undo();
  });

  it("leave a checkout with node_modules, or without a workspace, as it is", async () => {
    const installed = checkout({
      "package.json": JSON.stringify({ workspaces: ["a"] }),
      "a/package.json": "{}",
      "node_modules/x": "",
    });
    await (
      await linkWorkspacePackages(installed)
    )();
    expect(existsSync(join(installed, "node_modules/x"))).toBe(true);
    const plain = checkout({ "package.json": JSON.stringify({ name: "plain" }) });
    await linkWorkspacePackages(plain);
    expect(existsSync(join(plain, "node_modules"))).toBe(false);
  });

  it("remove only the links made here, and a stopped run's on the next one", async () => {
    const root = checkout({
      "package.json": JSON.stringify({ workspaces: ["a", "b"] }),
      "a/package.json": JSON.stringify({ name: "a" }),
      "b/package.json": JSON.stringify({ name: "@x/b" }),
    });
    // A run that was stopped: its links stay, and the next run takes them for its own.
    await linkWorkspacePackages(root);
    const undo = await linkWorkspacePackages(root);
    expect(readlinkSync(join(root, "node_modules/a"))).toBe(join(root, "a"));
    // An install meanwhile: its files and the link it replaced stay.
    writeFileSync(join(root, "node_modules/installed.txt"), "");
    unlinkSync(join(root, "node_modules/a"));
    symlinkSync(join(root, "b"), join(root, "node_modules/a"));
    await undo();
    expect(existsSync(join(root, "node_modules/installed.txt"))).toBe(true);
    expect(readlinkSync(join(root, "node_modules/a"))).toBe(join(root, "b"));
    expect(existsSync(join(root, "node_modules/@x"))).toBe(false);
  });
});
