// Builds the one package that goes to npm, in release/: the command line and the app bundled into
// one file, with the app's built files and the viewer next to it, and two entry points for tools
// that embed the review (`revonion/ui`, `revonion/schema`). Revonion's own packages are bundled or
// copied in; outside libraries stay dependencies, so npm installs them and their licences stay
// theirs. Run `pnpm -r build` first (`pnpm release:pack` does both), then `npm pack` in release/.

import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { build, type Plugin } from "esbuild";

const ROOT = join(import.meta.dirname, "..");
const OUT = join(ROOT, "release");
const DIST = join(OUT, "dist");
const pkg = (name: string) =>
  JSON.parse(readFileSync(join(ROOT, "packages", name, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };

/** Revonion's version: the one the CLI reports. */
const VERSION = /VERSION: string = "([^"]+)"/.exec(
  readFileSync(join(ROOT, "packages/engine/src/version.ts"), "utf8")
)![1]!;

for (const built of ["app/dist/index.html", "viewer/dist/viewer.html", "ui/dist/index.js", "schema/dist/index.js"]) {
  if (!existsSync(join(ROOT, "packages", built)))
    throw new Error(`packages/${built} is missing: run pnpm -r build first.`);
}
rmSync(OUT, { recursive: true, force: true });

/** Revonion's own packages are bundled; every other package stays an import. */
const ownOnly: Plugin = {
  name: "own-only",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) =>
      args.path.startsWith("@revonion/") || args.path.startsWith("node:") ? undefined : { external: true }
    );
  },
};
const bundled = await build({
  entryPoints: [join(ROOT, "packages/cli/src/bin.ts")],
  outfile: join(DIST, "bin.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  conditions: ["source"],
  plugins: [ownOnly],
  logLevel: "warning",
  metafile: true,
});

// Next to bin.js: the app's files (found as ./app) and the viewer (found as ../dist/viewer.html).
cpSync(join(ROOT, "packages/app/dist"), join(DIST, "app"), { recursive: true });
cpSync(join(ROOT, "packages/viewer/dist/viewer.html"), join(DIST, "viewer.html"));

// The embedding entry points: the UI's and the schema's builds, the UI pointing at the schema
// through this package (`revonion/schema`) instead of the workspace package.
cpSync(join(ROOT, "packages/schema/dist"), join(DIST, "schema"), {
  recursive: true,
  filter: (path) => !path.endsWith(".map"),
});
cpSync(join(ROOT, "packages/ui/dist"), join(DIST, "ui"), {
  recursive: true,
  filter: (path) => !/demo|\.map$/.test(relative(join(ROOT, "packages/ui/dist"), path)),
});
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
for (const file of files(join(DIST, "ui")).filter((f) => /\.(js|d\.ts)$/.test(f))) {
  writeFileSync(file, readFileSync(file, "utf8").replaceAll('"@revonion/schema"', '"revonion/schema"'));
}

// The outside packages the built code imports, at the versions the workspace uses.
const versions = Object.assign(
  {},
  ...["schema", "engine", "service", "cli", "viewer", "ui", "app"].map((name) => pkg(name).dependencies ?? {})
) as Record<string, string>;
// The bundle: what esbuild left as imports. The UI and schema builds: their import statements
// (each starts a line there) and dynamic imports.
const specs = Object.values(bundled.metafile.outputs).flatMap((out) =>
  out.imports.filter((i) => i.external).map((i) => i.path)
);
// Packages found at run time (`require.resolve`), which esbuild doesn't see as imports: the
// language servers (engine/src/code-facts/plugins.ts).
specs.push("tsrs");
for (const file of [...files(join(DIST, "ui")), ...files(join(DIST, "schema"))]) {
  if (!file.endsWith(".js")) continue;
  const source = readFileSync(file, "utf8");
  for (const m of [
    ...source.matchAll(/^(?:import|export) [^\n]*?from "([^"./][^"]*)";$/gm),
    ...source.matchAll(/^import "([^"./][^"]*)";$/gm),
    ...source.matchAll(/\bimport\(\s*"([^"./][^"]*)"\s*\)/g),
  ]) {
    specs.push(m[1]!);
  }
}
/** A specifier's package: `@scope/name` or `name`. */
const packageOf = (spec: string) =>
  spec
    .split("/")
    .slice(0, spec.startsWith("@") ? 2 : 1)
    .join("/");
const imported = new Set(specs.filter((s) => !s.startsWith("node:") && !s.startsWith("revonion/")).map(packageOf));
const peers = pkg("ui").peerDependencies ?? {};
const dependencies = Object.fromEntries(
  [...imported]
    .filter((name) => !(name in peers))
    .toSorted()
    .map((name) => {
      const version = versions[name];
      if (!version || version.startsWith("workspace:"))
        throw new Error(`No version for ${name}, which the build imports.`);
      return [name, version];
    })
);

writeFileSync(
  join(OUT, "package.json"),
  `${JSON.stringify(
    {
      name: "revonion",
      version: VERSION,
      description:
        "A team of AI agents reads the whole pull request; you make the calls that need a human. Review large, AI-written PRs without going insane.",
      keywords: ["code-review", "pull-request", "github", "ai", "agents", "claude-code", "codex", "review"],
      license: "AGPL-3.0-only",
      repository: { type: "git", url: "git+https://github.com/santosch/onion-review.git" },
      type: "module",
      bin: { revonion: "./dist/bin.js" },
      exports: {
        "./ui": { types: "./dist/ui/types/src/index.d.ts", default: "./dist/ui/index.js" },
        "./ui/style.css": "./dist/ui/style.css",
        "./schema": { types: "./dist/schema/index.d.ts", default: "./dist/schema/index.js" },
        "./package.json": "./package.json",
      },
      files: ["dist", "README.md", "LICENSE"],
      engines: { node: ">=22.18" },
      dependencies,
      peerDependencies: peers,
      peerDependenciesMeta: Object.fromEntries(Object.keys(peers).map((name) => [name, { optional: true }])),
    },
    null,
    2
  )}\n`
);
cpSync(join(ROOT, "README.md"), join(OUT, "README.md"));
cpSync(join(ROOT, "LICENSE"), join(OUT, "LICENSE"));
process.stdout.write(
  `Built revonion ${VERSION} in ${relative(ROOT, OUT)}/ with ${Object.keys(dependencies).length} dependencies: ${Object.keys(dependencies).join(", ")}\n`
);
