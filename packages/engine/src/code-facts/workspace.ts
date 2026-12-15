import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, readlink, rmdir, symlink, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, resolve, sep } from "node:path";

// A checkout without installed dependencies still has the repository's own packages: in a
// workspace (npm, yarn, pnpm), one package imports another by its name, which an install links
// into node_modules. Linking just those lets a server follow imports across the repository. Only
// links are made, nothing of the repository runs.

const NAME = /^(@[\w.-]+\/)?[\w.-]+$/;

/** The workspace's package folders, as its package.json or pnpm-workspace.yaml lists them. */
async function workspacePatterns(root: string): Promise<string[]> {
  const patterns: string[] = [];
  const manifest = await readFile(join(root, "package.json"), "utf8").catch(() => null);
  if (manifest !== null) {
    try {
      const { workspaces } = JSON.parse(manifest) as { workspaces?: unknown };
      const list = Array.isArray(workspaces)
        ? workspaces
        : (workspaces as { packages?: unknown } | undefined)?.packages;
      if (Array.isArray(list)) patterns.push(...list.filter((p): p is string => typeof p === "string"));
    } catch {
      // Not JSON: no workspaces from it.
    }
  }
  const pnpm = await readFile(join(root, "pnpm-workspace.yaml"), "utf8").catch(() => null);
  if (pnpm !== null) {
    let inPackages = false;
    for (const line of pnpm.split("\n")) {
      if (/^\S/.test(line)) inPackages = /^packages\s*:\s*$/.test(line);
      const item = inPackages ? /^\s+-\s*["']?([^"'#]+?)["']?\s*(#.*)?$/.exec(line) : null;
      if (item?.[1]) patterns.push(item[1]);
    }
  }
  return patterns;
}

/** The folders a pattern names: a folder, or `folder/*` (and `folder/**`, read as one level). */
async function foldersOf(root: string, pattern: string): Promise<string[]> {
  if (pattern.startsWith("!")) return [];
  const clean = normalize(pattern.replace(/\/\*\*?$/, "/*")).replace(/[\\/]+$/, "");
  if (clean.startsWith("..") || isAbsolute(clean)) return [];
  if (!clean.includes("*")) return [clean];
  if (clean !== "*" && !clean.endsWith(`${sep}*`)) return [];
  const parent = clean === "*" ? "." : clean.slice(0, -2);
  if (parent.includes("*")) return [];
  const entries = await readdir(join(root, parent), { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && e.name !== "node_modules").map((e) => join(parent, e.name));
}

/** In a node_modules made here: the links it holds, as `[name, folder]`, so only those get removed. */
const MARKER = ".revonion-links.json";

/** A package name a link can be made for: no path tricks, no `.` or `..` as a part. */
const linkable = (name: string) => NAME.test(name) && !name.split("/").some((part) => part === "." || part === "..");

/**
 * Removes the links a node_modules made here holds, then the folder if nothing else is in it. A
 * link someone replaced since, and anything else in the folder (an install run meanwhile), stays.
 */
async function unlinkAll(root: string): Promise<void> {
  const modules = join(root, "node_modules");
  const marker = await readFile(join(modules, MARKER), "utf8").catch(() => null);
  if (marker === null) return;
  let links: unknown;
  try {
    links = JSON.parse(marker);
  } catch {
    links = [];
  }
  for (const entry of Array.isArray(links) ? links : []) {
    const [name, folder] = entry as [unknown, unknown];
    if (typeof name !== "string" || typeof folder !== "string" || !linkable(name)) continue;
    const link = join(modules, name);
    const target = await readlink(link).catch(() => null);
    if (target === null || resolve(dirname(link), target) !== resolve(root, folder)) continue;
    await unlink(link).catch(() => {});
    if (name.startsWith("@")) await rmdir(dirname(link)).catch(() => {});
  }
  await unlink(join(modules, MARKER)).catch(() => {});
  await rmdir(modules).catch(() => {});
}

/**
 * Links the workspace's packages into `root/node_modules` when the checkout has none, and returns
 * what removes them again. A checkout with node_modules is left as it is, but for one made here
 * that a stopped run left behind: that is cleaned up first.
 */
export async function linkWorkspacePackages(root: string): Promise<() => Promise<void>> {
  const modules = join(root, "node_modules");
  const nothing = async () => {};
  await unlinkAll(root);
  if (existsSync(modules)) return nothing;
  const packages = new Map<string, string>();
  for (const pattern of await workspacePatterns(root)) {
    for (const folder of await foldersOf(root, pattern)) {
      const manifest = await readFile(join(root, folder, "package.json"), "utf8").catch(() => null);
      if (manifest === null) continue;
      try {
        const { name } = JSON.parse(manifest) as { name?: unknown };
        if (typeof name === "string" && linkable(name) && !packages.has(name)) packages.set(name, folder);
      } catch {
        // A broken package.json: that package stays unlinked.
      }
    }
  }
  if (packages.size === 0) return nothing;
  // Not recursive: if something made node_modules since the check, it fails and nothing is linked.
  await mkdir(modules);
  await writeFile(join(modules, MARKER), JSON.stringify([...packages]));
  try {
    for (const [name, folder] of packages) {
      const link = join(modules, name);
      await mkdir(dirname(link), { recursive: true });
      await symlink(join(root, folder), link, "junction");
    }
  } catch {
    // Whatever got linked helps; the rest stays unresolved.
  }
  return () => unlinkAll(root);
}
