import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { FileChange } from "@onion-review/schema";
import type { Git } from "./git.ts";

export interface DependencyChange {
  name: string;
  ecosystem: string;
  change: "added" | "removed" | "upgraded" | "downgraded";
  from?: string;
  to?: string;
  license?: string;
}

const SECTIONS = [
  ["dependencies", "npm"],
  ["devDependencies", "npm (dev)"],
  ["peerDependencies", "npm (peer)"],
  ["optionalDependencies", "npm (optional)"],
] as const;

type Manifest = Partial<Record<(typeof SECTIONS)[number][0], Record<string, string>>>;

function parseManifest(text: string | null): Manifest {
  if (!text) return {};
  try {
    return JSON.parse(text) as Manifest;
  } catch {
    return {};
  }
}

/** Compares version ranges by their numbers ("^1.2.3" < "~1.10.0"); good enough for a direction. */
function compareVersions(a: string, b: string): number {
  const numbers = (v: string) => (v.match(/\d+/g) ?? []).map(Number);
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Dependency changes between two package.json contents. */
export function diffManifests(before: string | null, after: string | null): DependencyChange[] {
  const [a, b] = [parseManifest(before), parseManifest(after)];
  const changes: DependencyChange[] = [];
  for (const [section, ecosystem] of SECTIONS) {
    const old = a[section] ?? {};
    const now = b[section] ?? {};
    for (const name of new Set([...Object.keys(old), ...Object.keys(now)])) {
      const from = old[name];
      const to = now[name];
      if (from === to) continue;
      if (from === undefined) changes.push({ name, ecosystem, change: "added", to: to! });
      else if (to === undefined) changes.push({ name, ecosystem, change: "removed", from });
      else
        changes.push({ name, ecosystem, change: compareVersions(to, from) < 0 ? "downgraded" : "upgraded", from, to });
    }
  }
  return changes.toSorted((x, y) => x.name.localeCompare(y.name));
}

/** The license an installed package declares, if it's installed in the checkout. */
async function installedLicense(root: string, name: string): Promise<string | undefined> {
  try {
    const manifest = JSON.parse(await readFile(join(root, "node_modules", name, "package.json"), "utf8")) as {
      license?: unknown;
    };
    return typeof manifest.license === "string" ? manifest.license : undefined;
  } catch {
    return undefined;
  }
}

/** Dependency changes in every package.json the PR touches. */
export async function collectDependencyChanges(
  git: Git,
  root: string,
  base: string,
  head: string,
  files: FileChange[]
): Promise<DependencyChange[]> {
  const manifests = files.filter((f) => f.path === "package.json" || f.path.endsWith("/package.json"));
  const changes: DependencyChange[] = [];
  for (const file of manifests) {
    const before = file.status === "added" ? null : await git.show(base, file.previousPath ?? file.path);
    const after = file.status === "deleted" ? null : await git.show(head, file.path);
    const dir = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
    for (const change of diffManifests(before, after)) {
      // Workspaces may install a package next to their manifest or hoist it to the root.
      const license =
        change.change === "removed"
          ? undefined
          : ((await installedLicense(join(root, dir), change.name)) ??
            (dir ? await installedLicense(root, change.name) : undefined));
      changes.push({ ...change, ...(license ? { license } : {}) });
    }
  }
  return changes;
}
