import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { windowCommands, type Host } from "../src/app-window.ts";
import { run, type Io } from "../src/cli.ts";
import { desktopEntry, desktopExec, hiddenRunner, install, withPath, wslCommand } from "../src/install.ts";
import { readRecord, recordPath, removeRecord, writeRecord } from "../src/server-record.ts";

const dir = mkdtempSync(join(tmpdir(), "onion-review-launcher-"));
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

  it("uses the browser ONION_REVIEW_BROWSER names first", () => {
    expect(windowCommands(URL, host({ env: { ONION_REVIEW_BROWSER: "/opt/vivaldi" } }))[0]).toEqual({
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
      icon,
    };
    const { paths } = await install(options);
    expect(paths).toEqual([
      join(data, "applications", "onion-review.desktop"),
      join(data, "icons", "hicolor", "scalable", "apps", "onion-review.svg"),
    ]);
    expect(readFileSync(paths[0]!, "utf8")).toBe(desktopEntry(withPath(options.argv, options.host), paths[1]!));
    // With this shell's PATH, which a menu doesn't give it.
    expect(readFileSync(paths[0]!, "utf8")).toContain("Exec=/usr/bin/env PATH=/usr/bin:/bin /usr/bin/node /x/bin.js\n");
    await install({ ...options, remove: true });
    expect(() => statSync(paths[0]!)).toThrow();
  });
});

describe("the WSL shortcut", () => {
  it("runs onion-review in the distribution without a shell, from a script that shows no window", () => {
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
  const before = process.env.ONION_REVIEW_HOME;
  beforeEach(() => {
    process.env.ONION_REVIEW_HOME = join(dir, "home");
  });
  afterEach(() => {
    if (before === undefined) delete process.env.ONION_REVIEW_HOME;
    else process.env.ONION_REVIEW_HOME = before;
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

  it("lets stop say so when nothing runs, also when the record is stale", async () => {
    await writeRecord({ pid: 41, port: 1, key: "stale" });
    const err: string[] = [];
    const io: Io = { cwd: dir, stdout: () => undefined, stderr: (t) => err.push(t) };
    expect(await run(["stop"], io)).toBe(0);
    expect(err).toEqual(["onion-review isn't running."]);
  });
});
