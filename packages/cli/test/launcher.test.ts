import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { run, type Io } from "../src/cli.ts";

// Launching is localapp's (and tested there); what is Revonion's: its server's record lives in
// Revonion's storage, where programs that embed Revonion find it, and `start` and `stop` use it.

const dir = mkdtempSync(join(tmpdir(), "revonion-launcher-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the running server's record", () => {
  const before = process.env.REVONION_HOME;
  const home = join(dir, "home");
  const writeRecord = (record: { pid: number; port: number; key: string }) => {
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, "server.json"), JSON.stringify(record), { mode: 0o600 });
  };
  beforeEach(() => {
    process.env.REVONION_HOME = home;
  });
  afterEach(() => {
    if (before === undefined) delete process.env.REVONION_HOME;
    else process.env.REVONION_HOME = before;
    vi.restoreAllMocks();
  });

  it("lets start report the server that runs, without starting another", async () => {
    // A server that answers like Revonion's behind localapp's gate: only with its key.
    const server = createServer((request, response) => {
      const port = (server.address() as AddressInfo).port;
      const ok = request.headers.cookie === `localapp-revonion-${port}=live`;
      const body = request.url === "/__localapp/ping" ? { ok, name: "revonion", pid: process.pid } : { ok };
      response.writeHead(ok ? 200 : 401, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    const port = (server.address() as AddressInfo).port;
    try {
      writeRecord({ pid: process.pid, port, key: "live" });
      const out: string[] = [];
      const io: Io = { cwd: dir, stdout: (t) => out.push(t), stderr: () => undefined };
      expect(await run(["start"], io)).toBe(0);
      expect(out.map((t) => JSON.parse(t) as unknown)).toEqual([{ port, pid: process.pid }]);
    } finally {
      server.close();
    }
  });

  it("lets stop say so when nothing runs, also when the record is stale", async () => {
    writeRecord({ pid: 999_999_999, port: 1, key: "stale" });
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const io: Io = { cwd: dir, stdout: () => undefined, stderr: () => undefined };
    expect(await run(["stop"], io)).toBe(0);
    expect(said.mock.calls).toEqual([["Revonion isn't running."]]);
  });
});
