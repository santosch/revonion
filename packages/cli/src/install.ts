import { execFile } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Host } from "./app-window.ts";
import { icnsFromPng, icoFromPng } from "./icons.ts";

// `revonion install`: an entry in the system's app menu that opens revonion, the way the
// running CLI was started (so a checkout of revonion works as well as an installed one).

/** How the entry is shown. */
const NAME = "Revonion";
/** How its files are named. */
const ID = "revonion";
const DESCRIPTION = "Review large pull requests from the outside in";

/** The command that starts this CLI, e.g. [node, --conditions=source, …/bin.ts]. */
export const thisCli = (): string[] => [process.execPath, ...process.execArgv, process.argv[1]!];

/**
 * An Exec line of a desktop entry, as the spec asks: arguments quoted where needed (with `"`, `` ` ``,
 * `$` and `\` escaped inside the quotes), then every backslash doubled for the file's string escapes.
 */
export function desktopExec(argv: readonly string[]): string {
  return argv
    .map((arg) => {
      const escaped = arg.replace(/%/g, "%%");
      if (/^[\w@%+=:,./-]+$/.test(escaped)) return escaped;
      return `"${escaped.replace(/(["`$\\])/g, "\\$1")}"`.replace(/\\/g, "\\\\");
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

/** The app's icon files. */
export interface IconFiles {
  svg: string;
  /** 256×256, transparent. */
  png256: string;
  /** 512×512, on its own tile (for macOS). */
  tile512: string;
}

interface Options {
  host: Host;
  argv: readonly string[];
  icons: IconFiles;
  remove?: boolean;
}

async function linux({ host, argv, icons, remove }: Options): Promise<Installed> {
  const data = host.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share");
  const entry = join(data, "applications", `${ID}.desktop`);
  const iconPath = join(data, "icons", "hicolor", "scalable", "apps", `${ID}.svg`);
  if (remove) {
    await Promise.all([rm(entry, { force: true }), rm(iconPath, { force: true })]);
    return { paths: [entry, iconPath] };
  }
  await mkdir(dirname(iconPath), { recursive: true });
  await copyFile(icons.svg, iconPath);
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(entry, desktopEntry(argv, iconPath));
  return { paths: [entry, iconPath] };
}

async function mac({ argv, icons, remove }: Options): Promise<Installed> {
  const app = join(homedir(), "Applications", `${NAME}.app`);
  if (remove) {
    await rm(app, { recursive: true, force: true });
    return { paths: [app] };
  }
  const contents = join(app, "Contents");
  await mkdir(join(contents, "MacOS"), { recursive: true });
  await mkdir(join(contents, "Resources"), { recursive: true });
  await writeFile(join(contents, "Resources", `${ID}.icns`), icnsFromPng(await readFile(icons.tile512)));
  await writeFile(
    join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>${NAME}</string>
  <key>CFBundleIdentifier</key><string>dev.revonion.launcher</string>
  <key>CFBundleExecutable</key><string>${ID}</string>
  <key>CFBundleIconFile</key><string>${ID}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSUIElement</key><true/>
</dict></plist>
`
  );
  const script = join(contents, "MacOS", ID);
  await writeFile(script, `#!/bin/sh\nexec ${argv.map(shQuote).join(" ")}\n`);
  await chmod(script, 0o755);
  return { paths: [app] };
}

/** A small script that runs `command` without any window (a shortcut can only minimize one). */
export function hiddenRunner(command: string): string {
  return `CreateObject("WScript.Shell").Run "${command.replace(/"/g, '""')}", 0, False\r\n`;
}

/** The command the WSL shortcut runs: revonion in the distribution, with no shell in between. */
export function wslCommand(distro: string, argv: readonly string[]): string {
  return ["wsl.exe", "-d", distro, "--cd", "~", "--exec", ...argv, "open", "--wait"].map(winArg).join(" ");
}

/**
 * On WSL, a Windows Start menu shortcut that runs revonion in the distribution, through a
 * script that shows no window. It waits while the server runs: WSL stops a distribution's processes
 * once nothing Windows started in it runs any more.
 */
async function wsl({ host, argv, icons, remove }: Options): Promise<Installed> {
  const distro = host.env.WSL_DISTRO_NAME;
  if (!distro) throw new Error("WSL_DISTRO_NAME isn't set, so the shortcut wouldn't know the distribution.");
  const paths = [
    `$p = [Environment]::GetFolderPath('Programs') + '\\${NAME}.lnk'`,
    `$d = Join-Path $env:LOCALAPPDATA '${ID}'`,
    `$v = Join-Path $d '${ID}.vbs'`,
    `$i = Join-Path $d '${ID}.ico'`,
  ];
  // Without an icon of its own, the shortcut shows the icon of the program it runs (wscript.exe).
  // Windows copies the .ico from here, by the path Windows has for this distribution's files.
  const staging = remove ? null : await mkdtemp(join(tmpdir(), `${ID}-icon-`));
  let icoForWindows = "";
  if (staging) {
    const ico = join(staging, `${ID}.ico`);
    await writeFile(ico, icoFromPng(await readFile(icons.png256), 256));
    icoForWindows = (await promisify(execFile)("wslpath", ["-w", ico])).stdout.trim();
  }
  const script = remove
    ? [...paths, "Remove-Item -LiteralPath $p, $d -Recurse -ErrorAction SilentlyContinue", "$p; $d"]
    : [
        ...paths,
        "New-Item -ItemType Directory -Force -Path $d | Out-Null",
        `Set-Content -LiteralPath $v -Encoding ASCII -NoNewline -Value ${psQuote(hiddenRunner(wslCommand(distro, argv)))}`,
        `Copy-Item -LiteralPath ${psQuote(icoForWindows)} -Destination $i -Force`,
        "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($p)",
        `$s.TargetPath = "$env:WINDIR\\System32\\wscript.exe"`,
        `$s.Arguments = '"' + $v + '"'`,
        "$s.IconLocation = $i + ',0'",
        `$s.Description = ${psQuote(DESCRIPTION)}`,
        "$s.Save()",
        "$p; $v; $i",
      ];
  try {
    const { stdout } = await promisify(execFile)("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script.join("; "),
    ]);
    return { paths: stdout.trim().split(/\r?\n/) };
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true });
  }
}

/**
 * The command with this shell's PATH: a menu starts it with a bare one, which lacks what revonion
 * runs (claude, gh, git) when they live in ~/.local/bin or a node version manager. On WSL, the
 * Windows folders are left out (the shortcut's command line is limited in length).
 */
export function withPath(argv: readonly string[], host: Host): string[] {
  // Where revonion keeps its things, if this shell says so.
  const home = host.env.REVONION_HOME ? [`REVONION_HOME=${host.env.REVONION_HOME}`] : [];
  const kept = (dir: string) =>
    dir !== "" &&
    // What a package manager adds while it runs a script (as with `pnpm revonion install`).
    !dir.includes("/node_modules/.bin") &&
    !dir.includes("node-gyp-bin") &&
    !(host.wsl && dir.startsWith("/mnt/"));
  const dirs = new Set((host.env.PATH ?? "").split(":").filter(kept));
  return ["/usr/bin/env", `PATH=${[...dirs].join(":")}`, ...home, ...argv];
}

/** Adds revonion to the app menu (or removes it again). */
export function install(options: Options): Promise<Installed> {
  const { host } = options;
  const withEnv = { ...options, argv: withPath(options.argv, host) };
  if (host.platform === "darwin") return mac(withEnv);
  if (host.wsl) return wsl(withEnv);
  if (host.platform === "linux") return linux(withEnv);
  return Promise.reject(new Error(`Installing isn't supported on ${host.platform}.`));
}
