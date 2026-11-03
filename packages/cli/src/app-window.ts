import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

// Opens the app in a window of its own: a Chromium browser's app mode (Chrome, Edge, Chromium,
// Brave), else a tab of the default browser. On WSL, the Windows browser.

export interface Command {
  command: string;
  args: string[];
}

export interface Host {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  wsl: boolean;
  exists: (path: string) => boolean;
}

export function isWsl(platform = process.platform, env = process.env): boolean {
  if (platform !== "linux") return false;
  if (env.WSL_DISTRO_NAME) return true;
  try {
    return /microsoft/i.test(readFileSync("/proc/version", "utf8"));
  } catch {
    return false;
  }
}

export const thisHost = (): Host => ({
  platform: process.platform,
  env: process.env,
  wsl: isWsl(),
  exists: existsSync,
});

const LINUX = [
  "google-chrome",
  "google-chrome-stable",
  "microsoft-edge",
  "chromium",
  "chromium-browser",
  "brave-browser",
];
const MAC = ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"];
const WINDOWS = [
  "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe",
  "/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe",
];

/**
 * The ways to open `url` on this host, best first: app windows, then the default browser.
 * ONION_REVIEW_BROWSER names a Chromium browser to use instead.
 */
export function windowCommands(url: string, host: Host): Command[] {
  const app = `--app=${url}`;
  const chosen = host.env.ONION_REVIEW_BROWSER;
  const commands: Command[] = chosen ? [{ command: chosen, args: [app] }] : [];
  if (host.platform === "darwin") {
    const installed = MAC.filter((name) =>
      [join("/Applications", `${name}.app`), join(homedir(), "Applications", `${name}.app`)].some(host.exists)
    );
    commands.push(...installed.map((name) => ({ command: "open", args: ["-na", name, "--args", app] })));
    commands.push({ command: "open", args: [url] });
  } else if (host.wsl) {
    commands.push(...WINDOWS.filter(host.exists).map((path) => ({ command: path, args: [app] })));
    // By its path: a menu entry's PATH has no Windows folders (see install.ts).
    commands.push({ command: "/mnt/c/Windows/explorer.exe", args: [url] });
  } else {
    const path = (host.env.PATH ?? "").split(delimiter).filter(Boolean);
    const found = LINUX.flatMap((name) =>
      path
        .map((dir) => join(dir, name))
        .filter(host.exists)
        .slice(0, 1)
    );
    commands.push(...found.map((command) => ({ command, args: [app] })));
    commands.push({ command: "xdg-open", args: [url] });
  }
  return commands;
}

/** How long a browser gets to fail (no display, a broken install) before it counts as started. */
const SETTLE_MS = 1500;

/**
 * Starts a command without waiting for it to end; false if it couldn't start, or ended with an
 * error right away. (A browser that hands the window to its running instance ends at once, fine.)
 */
function start({ command, args }: Command): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.once("error", () => resolve(false));
    child.once("spawn", () => {
      child.unref();
      const settled = setTimeout(() => resolve(true), SETTLE_MS);
      child.once("exit", (code) => {
        clearTimeout(settled);
        resolve(code === 0);
      });
    });
  });
}

/** Opens `url` the best way this host allows; returns what opened it, or null if nothing could. */
export async function openWindow(url: string, host = thisHost()): Promise<Command | null> {
  for (const command of windowCommands(url, host)) if (await start(command)) return command;
  return null;
}
