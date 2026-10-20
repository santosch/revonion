// Fails when any installed dependency has a license outside the allowlist.
// onion-review is AGPL-3.0 licensed. Shipped dependencies stay permissive, so the license of
// onion-review itself remains our choice (e.g. a commercial license next to the AGPL).
import { execFileSync } from "node:child_process";

const ALLOWED = new Set([
  "MIT",
  "MIT-0",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "CC-BY-4.0",
  "Python-2.0",
  "Unlicense",
]);

// Weak copyleft is acceptable for build/test tooling that never ships with
// onion-review (e.g. lightningcss, used unmodified by Vite and Tailwind).
const DEV_ONLY_ALLOWED = new Set(["MPL-2.0"]);

// Exceptions need a reason. Format: "package-name": "why it's fine".
const EXCEPTIONS: Record<string, string> = {};

/** Output of `pnpm licenses list --json`: packages grouped by license. */
type LicenseList = Record<string, { name: string; versions: string[] }[]>;

function listLicenses(prodOnly: boolean): LicenseList {
  const args = ["licenses", "list", "--json", ...(prodOnly ? ["--prod"] : [])];
  const output = execFileSync("pnpm", args, { encoding: "utf8" }).trim();
  return output ? (JSON.parse(output) as LicenseList) : {};
}

/** Accepts SPDX expressions like "(MIT OR Apache-2.0)" if any alternative is allowed. */
function isAllowed(license: string, allowed: Set<string>): boolean {
  const alternatives = license.replace(/[()]/g, "").split(/\s+OR\s+/);
  return alternatives.some((alt) => alt.split(/\s+AND\s+/).every((part) => allowed.has(part.trim())));
}

function findViolations(byLicense: LicenseList, allowed: Set<string>): string[] {
  const violations: string[] = [];
  for (const [license, packages] of Object.entries(byLicense)) {
    if (isAllowed(license, allowed)) continue;
    for (const pkg of packages) {
      if (pkg.name in EXCEPTIONS) continue;
      violations.push(`${pkg.name}@${pkg.versions.join(",")}: ${license}`);
    }
  }
  return violations;
}

const prod = listLicenses(true);
const all = listLicenses(false);
const prodViolations = findViolations(prod, ALLOWED);
const devViolations = findViolations(all, new Set([...ALLOWED, ...DEV_ONLY_ALLOWED]));

if (prodViolations.length > 0 || devViolations.length > 0) {
  if (prodViolations.length > 0) {
    console.error("Shipped dependencies with licenses outside the allowlist:\n  " + prodViolations.join("\n  "));
  }
  if (devViolations.length > 0) {
    console.error("Dev dependencies with licenses outside the allowlist:\n  " + devViolations.join("\n  "));
  }
  process.exit(1);
}
console.log(`Shipped dependency licenses: ${Object.keys(prod).join(", ") || "none"}`);
console.log(`All dependency licenses: ${Object.keys(all).join(", ")}`);
