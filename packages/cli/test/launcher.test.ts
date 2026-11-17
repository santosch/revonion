import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { windowCommands, type Host } from "../src/app-window.ts";
import { run, type Io } from "../src/cli.ts";
import { icnsFromPng, icoFromPng } from "../src/icons.ts";
import { desktopEntry, desktopExec, hiddenRunner, install, withPath, wslCommand } from "../src/install.ts";
import { readRecord, recordPath, removeRecord, writeRecord } from "../src/server-record.ts";

const dir = mkdtempSync(join(tmpdir(), "revonion-launcher-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const host = (patch: Partial<Host>, files: string[] = []): Host => ({
  platform: "linux",
  env: { PATH: "/usr/bin:/bin" },
  wsl: false,
  exists: (path) => files.includes(path),
  ...patch,
});
const URL = "http://127.0.0.1:4420/?key=k";

describe("the app's window", () => {
  it("is a Chromium app window when there is one, else the default browser", () => {
    expect(windowCommands(URL, host({}, ["/usr/bin/chromium", "/bin/chromium"]))).toEqual([
      { command: "/usr/bin/chromium", args: [`--app=${URL}`] },
      { command: "xdg-open", args: [URL] },
    ]);
    expect(windowCommands(URL, host({}))).toEqual([{ command: "xdg-open", args: [URL] }]);
  });

  it("is the Windows browser on WSL", () => {
    const edge = "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
    expect(windowCommands(URL, host({ wsl: true }, [edge, "/usr/bin/google-chrome"]))).toEqual([
      { command: edge, args: [`--app=${URL}`] },
      { command: "/mnt/c/Windows/explorer.exe", args: [URL] },
    ]);
  });

  it("opens Chrome as a new app instance on macOS", () => {
    expect(windowCommands(URL, host({ platform: "darwin" }, ["/Applications/Google Chrome.app"]))).toEqual([
      { command: "open", args: ["-na", "Google Chrome", "--args", `--app=${URL}`] },
      { command: "open", args: [URL] },
    ]);
  });

  it("uses the browser REVONION_BROWSER names first", () => {
    expect(windowCommands(URL, host({ env: { REVONION_BROWSER: "/opt/vivaldi" } }))[0]).toEqual({
      command: "/opt/vivaldi",
      args: [`--app=${URL}`],
    });
  });
});

describe("the menu entry", () => {
  it("quotes what a desktop entry's Exec line needs quoted", () => {
    expect(desktopExec(["/usr/bin/node", "--conditions=source", "/home/me/my code/bin.ts", "100%"])).toBe(
      '/usr/bin/node --conditions=source "/home/me/my code/bin.ts" 100%%'
    );
    // Quoting escapes, then the file's own: every backslash doubled.
    expect(desktopExec(['/a "b"/$c'])).toBe('"/a \\\\"b\\\\"/\\\\$c"');
  });

  it("is a desktop entry and an icon on Linux, and goes again with --remove", async () => {
    const data = join(dir, "data");
    const icon = join(dir, "icon.svg");
    writeFileSync(icon, "<svg/>");
    const options = {
      host: host({ env: { XDG_DATA_HOME: data, PATH: "/usr/bin:/bin" } }),
      argv: ["/usr/bin/node", "/x/bin.js"],
      icons: { svg: icon, png256: "", tile512: "" },
    };
    const { paths } = await install(options);
    expect(paths).toEqual([
      join(data, "applications", "revonion.desktop"),
      join(data, "icons", "hicolor", "scalable", "apps", "revonion.svg"),
    ]);
    expect(readFileSync(paths[0]!, "utf8")).toBe(desktopEntry(withPath(options.argv, options.host), paths[1]!));
    // With this shell's PATH, which a menu doesn't give it.
    expect(readFileSync(paths[0]!, "utf8")).toContain("Exec=/usr/bin/env PATH=/usr/bin:/bin /usr/bin/node /x/bin.js\n");
    await install({ ...options, remove: true });
    expect(() => statSync(paths[0]!)).toThrow();
  });
});

describe("the icon files", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  it("wrap the PNG in an .ico: one entry, the PNG right after the header", () => {
    const ico = icoFromPng(png, 256);
    const view = new DataView(ico.buffer);
    expect([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true)]).toEqual([0, 1, 1]);
    expect([ico[6], ico[7], view.getUint16(12, true)]).toEqual([0, 0, 32]);
    expect([view.getUint32(14, true), view.getUint32(18, true)]).toEqual([png.length, 22]);
    expect([...ico.slice(22)]).toEqual([...png]);
    expect(() => icoFromPng(png, 512)).toThrow(RangeError);
  });

  it("wrap the PNG in an .icns as its 512×512 image", () => {
    const icns = icnsFromPng(png);
    const text = (from: number) => String.fromCharCode(...icns.slice(from, from + 4));
    const view = new DataView(icns.buffer);
    expect([text(0), view.getUint32(4), text(8), view.getUint32(12)]).toEqual([
      "icns",
      16 + png.length,
      "ic09",
      8 + png.length,
    ]);
    expect([...icns.slice(16)]).toEqual([...png]);
  });
});

describe("the WSL shortcut", () => {
  it("runs revonion in the distribution without a shell, from a script that shows no window", () => {
    const command = wslCommand("Ubuntu", ["/usr/bin/env", "PATH=/a b:/c", "/home/me/bin.js"]);
    expect(command).toBe('wsl.exe -d Ubuntu --cd ~ --exec /usr/bin/env "PATH=/a b:/c" /home/me/bin.js open --wait');
    expect(hiddenRunner(command)).toBe(
      'CreateObject("WScript.Shell").Run "wsl.exe -d Ubuntu --cd ~ --exec /usr/bin/env ""PATH=/a b:/c"" /home/me/bin.js open --wait", 0, False\r\n'
    );
  });
});

describe("the menu entry's PATH", () => {
  it("is this shell's, without a package manager's folders, nor Windows' on WSL", () => {
    const env = {
      PATH: "/repo/node_modules/.bin:/home/me/.local/bin:/usr/bin:/mnt/c/Program Files/Git/cmd:/usr/bin:/mnt/c/Windows",
    };
    expect(withPath(["node"], host({ wsl: true, env }))).toEqual([
      "/usr/bin/env",
      "PATH=/home/me/.local/bin:/usr/bin",
      "node",
    ]);
  });
});

describe("the running server's record", () => {
  const before = process.env.REVONION_HOME;
  beforeEach(() => {
    process.env.REVONION_HOME = join(dir, "home");
  });
  afterEach(() => {
    if (before === undefined) delete process.env.REVONION_HOME;
    else process.env.REVONION_HOME = before;
  });

  it("is only this user's to read, and only its own server removes it", async () => {
    await writeRecord({ pid: 41, port: 4420, key: "secret" });
    expect((statSync(recordPath()).mode % 0o1000).toString(8)).toBe("600");
    expect(await readRecord()).toEqual({ pid: 41, port: 4420, key: "secret" });
    await removeRecord(42);
    expect(await readRecord()).not.toBeNull();
    await removeRecord(41);
    expect(await readRecord()).toBeNull();
  });

  it("lets start report the server that runs, without starting another", async () => {
    // A server that answers like Revonion's: its ping, only with its key.
    const server = createServer((request, response) => {
      const ok = request.url === "/api/ping" && request.headers.cookie?.includes("=live");
      response.writeHead(ok ? 200 : 401, { "content-type": "application/json" }).end(JSON.stringify({ ok }));
    });
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    const port = (server.address() as AddressInfo).port;
    try {
      await writeRecord({ pid: 4242, port, key: "live" });
      const out: string[] = [];
      const io: Io = { cwd: dir, stdout: (t) => out.push(t), stderr: () => undefined };
      expect(await run(["start"], io)).toBe(0);
      expect(out.map((t) => JSON.parse(t) as unknown)).toEqual([{ port, pid: 4242 }]);
    } finally {
      server.close();
    }
  });

  it("lets stop say so when nothing runs, also when the record is stale", async () => {
    await writeRecord({ pid: 41, port: 1, key: "stale" });
    const err: string[] = [];
    const io: Io = { cwd: dir, stdout: () => undefined, stderr: (t) => err.push(t) };
    expect(await run(["stop"], io)).toBe(0);
    expect(err).toEqual(["Revonion isn't running."]);
  });
});
