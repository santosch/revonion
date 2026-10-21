import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { demoBundle } from "@onion-review/ui/demo";
import { afterEach, describe, expect, it } from "vitest";
import { run, type Io } from "../src/cli.ts";

function io(cwd = process.cwd()) {
  const out: string[] = [];
  const err: string[] = [];
  const value: Io = { cwd, stdout: (t) => out.push(t), stderr: (t) => err.push(t) };
  return { io: value, out, err };
}

describe("onion-review", () => {
  const dir = mkdtempSync(join(tmpdir(), "onion-review-cli-"));
  afterEach(() => rmSync(join(dir, "review.html"), { force: true }));

  it("prints help and version", async () => {
    const help = io();
    expect(await run(["--help"], help.io)).toBe(0);
    expect(help.out[0]).toContain("onion-review generate");
    const version = io();
    expect(await run(["--version"], version.io)).toBe(0);
    expect(version.out[0]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("rejects unknown commands and options with exit code 2", async () => {
    const unknown = io();
    expect(await run(["review"], unknown.io)).toBe(2);
    expect(unknown.err[0]).toContain('Unknown command "review"');
    const option = io();
    expect(await run(["generate", "--nope"], option.io)).toBe(2);
    const pr = io();
    expect(await run(["generate", "--pr", "abc"], pr.io)).toBe(2);
    expect(pr.err[0]).toContain('--pr must be a PR number, got "abc"');
  });

  it("turns a bundle into a single HTML file", async () => {
    const bundlePath = join(dir, "review.json");
    writeFileSync(bundlePath, JSON.stringify(demoBundle));
    const result = io(dir);
    expect(await run(["html", bundlePath], result.io)).toBe(0);
    const html = readFileSync(join(dir, "review.html"), "utf8");
    expect(html).toContain("<title>#482 Download invoices as PDF · onion-review</title>");
    expect(html).toContain('"title":"Download invoices as PDF"');
  });

  it("explains an invalid bundle with exit code 1", async () => {
    const bundlePath = join(dir, "broken.json");
    writeFileSync(bundlePath, JSON.stringify({ schemaVersion: 1 }));
    const result = io(dir);
    expect(await run(["html", bundlePath], result.io)).toBe(1);
    expect(result.err[0]).toContain("is not a valid review bundle");
  });

  it("explains being run outside a repository", async () => {
    const result = io(dir);
    expect(await run(["generate", "--pr", "1"], result.io)).toBe(1);
    expect(result.err.at(-1)).toContain("is not inside a git repository");
  });
});
