import { spawn } from "node:child_process";

// Links from the app open in the default browser. The app's window is a Chromium app window
// (localapp's `--app=`), which opens a link's new window as a tab of that same browser, whatever
// the default is. So the app hands web links to the server, and the server to the system.

/** How this machine opens a link in its default browser (no shell, so the link stays one argument). */
export function openCommand(
  url: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): { command: string; args: string[] } {
  if (platform === "darwin") return { command: "open", args: [url] };
  if (platform === "win32") {
    return {
      command: `${env.SystemRoot ?? env.WINDIR ?? "C:\\Windows"}\\System32\\rundll32.exe`,
      args: ["url.dll,FileProtocolHandler", url],
    };
  }
  // In WSL the browser is Windows' (localhost is forwarded), as for the app's window.
  if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) {
    return { command: "/mnt/c/Windows/System32/rundll32.exe", args: ["url.dll,FileProtocolHandler", url] };
  }
  return { command: "xdg-open", args: [url] };
}

/** Opens `url` (an http(s) link, checked by the server) in the default browser. */
export function openLink(url: string): Promise<void> {
  const { command, args } = openCommand(url);
  return new Promise((done, fail) => {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.once("error", fail);
    child.once("spawn", () => {
      child.unref();
      done();
    });
  });
}
