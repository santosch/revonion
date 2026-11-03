import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Host } from "./app-window.ts";

// `onion-review install`: an entry in the system's app menu that opens onion-review, the way the
// running CLI was started (so a checkout of onion-review works as well as an installed one).

const NAME = "onion-review";
const DESCRIPTION = "Review large pull requests from the outside in";

/** The command that starts this CLI, e.g. [node, --conditions=source, …/bin.ts]. */
export const thisCli = (): string[] => [process.execPath, ...process.execArgv, process.argv[1]!];

/** An Exec line of a desktop entry: arguments quoted where needed, as the spec asks. */
export function desktopExec(argv: readonly string[]): string {
  return argv
    .map((arg) => {
      const escaped = arg.replace(/%/g, "%%");
      return /^[\w@%+=:,./-]+$/.test(escaped) ? escaped : `"${escaped.replace(/(["`$\\])/g, "\\$1")}"`;
    })
    .join(" ");
}

export function desktopEntry(argv: readonly string[], icon: string): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${NAME}`,
    `Comment=${DESCRIPTION}`,
    `Exec=${desktopExec(argv)}`,
    `Icon=${icon}`,
    "Terminal=false",
    "Categories=Development;",
    "",
  ].join("\n");
}

const shQuote = (arg: string) => `'${arg.replace(/'/g, `'\\''`)}'`;
const psQuote = (text: string) => `'${text.replace(/'/g, "''")}'`;
/** An argument on a Windows command line. */
const winArg = (arg: string) => (/[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg);

export interface Installed {
  /** What was created, for the user to see. */
  paths: string[];
}

interface Options {
  host: Host;
  argv: readonly string[];
  /** The app's icon (an SVG). */
  icon: string;
  remove?: boolean;
}

async function linux({ host, argv, icon, remove }: Options): Promise<Installed> {
  const data = host.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share");
  const entry = join(data, "applications", `${NAME}.desktop`);
  const iconPath = join(data, "icons", "hicolor", "scalable", "apps", `${NAME}.svg`);
  if (remove) {
    await Promise.all([rm(entry, { force: true }), rm(iconPath, { force: true })]);
    return { paths: [entry, iconPath] };
  }
  await mkdir(dirname(iconPath), { recursive: true });
  await copyFile(icon, iconPath);
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(entry, desktopEntry(argv, iconPath));
  return { paths: [entry, iconPath] };
}

async function mac({ argv, remove }: Options): Promise<Installed> {
  const app = join(homedir(), "Applications", `${NAME}.app`);
  if (remove) {
    await rm(app, { recursive: true, force: true });
    return { paths: [app] };
  }
  const contents = join(app, "Contents");
  await mkdir(join(contents, "MacOS"), { recursive: true });
  await writeFile(
    join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>${NAME}</string>
  <key>CFBundleIdentifier</key><string>dev.onion-review.launcher</string>
  <key>CFBundleExecutable</key><string>${NAME}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSUIElement</key><true/>
</dict></plist>
`
  );
  const script = join(contents, "MacOS", NAME);
  await writeFile(script, `#!/bin/sh\nexec ${argv.map(shQuote).join(" ")}\n`);
  await chmod(script, 0o755);
  return { paths: [app] };
}

/**
 * On WSL, a Windows Start menu shortcut that runs onion-review in the distribution. It waits while
 * the server runs, in a minimized window: WSL stops a distribution's processes once nothing
 * Windows started in it runs any more.
 */
async function wsl({ host, argv, remove }: Options): Promise<Installed> {
  const distro = host.env.WSL_DISTRO_NAME;
  if (!distro) throw new Error("WSL_DISTRO_NAME isn't set, so the shortcut wouldn't know the distribution.");
  const args = ["-d", distro, "--cd", "~", "--", ...argv, "open", "--wait"].map(winArg).join(" ");
  const link = `[Environment]::GetFolderPath('Programs') + '\\${NAME}.lnk'`;
  const script = remove
    ? `$p = ${link}; Remove-Item -LiteralPath $p -ErrorAction SilentlyContinue; $p`
    : [
        `$p = ${link}`,
        "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($p)",
        `$s.TargetPath = "$env:WINDIR\\System32\\wsl.exe"`,
        `$s.Arguments = ${psQuote(args)}`,
        "$s.WindowStyle = 7",
        `$s.Description = ${psQuote(DESCRIPTION)}`,
        "$s.Save()",
        "$p",
      ].join("; ");
  const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script]);
  return { paths: [stdout.trim()] };
}

/** Adds onion-review to the app menu (or removes it again). */
export function install(options: Options): Promise<Installed> {
  if (options.host.platform === "darwin") return mac(options);
  if (options.host.wsl) return wsl(options);
  if (options.host.platform === "linux") return linux(options);
  return Promise.reject(new Error(`Installing isn't supported on ${options.host.platform}.`));
}
