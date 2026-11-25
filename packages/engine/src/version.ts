/** revonion's version, recorded in every bundle. */
export const VERSION: string = "0.0.0";

/** The version of a build from the repository that isn't a published release. */
export const UNRELEASED: string = "0.0.0";

/** Revonion's repository on GitHub, and its package on npm: where updates come from. */
export const REPOSITORY = { owner: "santosch", repo: "onion-review", branch: "main" } as const;
export const PACKAGE = "revonion";
