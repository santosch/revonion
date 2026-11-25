import { PACKAGE, REPOSITORY } from "@revonion/engine";
import type { RevonionCommit, UpdateStatus } from "@revonion/schema";

// Whether a newer Revonion is out than the one running. A checkout of the repository asks GitHub
// how many commits its main branch has that the checkout's commit hasn't (the repository may be
// private, so with the reviewer's token); the npm package asks npm for its latest version. Asked
// at most every few hours, unless the reviewer asks to check now.

/** How Revonion runs here. */
export type Install =
  /** A checkout of the repository: where it is, and its commit when the server started. */
  | { kind: "checkout"; root: string; commit: string; date: string }
  /** The npm package, at its version. */
  | { kind: "package"; version: string };

/** How long a check's answer holds, and a failed check's. */
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 10 * 60 * 1000;
/** The newest commits a checkout lists as what's new. */
const CHANGES = 5;

export interface UpdatesOptions {
  install: Install;
  /** The GitHub token, for a checkout; without it, GitHub shows only public repositories. */
  token?: string;
  fetch?: typeof fetch;
  now?: () => number;
}

const GITHUB = `https://api.github.com/repos/${REPOSITORY.owner}/${REPOSITORY.repo}`;
const REPOSITORY_URL = `https://github.com/${REPOSITORY.owner}/${REPOSITORY.repo}`;

interface GitHubCommit {
  sha: string;
  html_url: string;
  commit: { message: string; committer: { date: string } | null };
}

const commitOf = (c: GitHubCommit): RevonionCommit => ({
  sha: c.sha,
  title: c.commit.message.split("\n")[0] ?? "",
  date: c.commit.committer?.date ?? "",
  url: c.html_url,
});

/** Whether version `a` is newer than `b` (x.y.z; a pre-release is older than its release). */
export function newer(a: string, b: string): boolean {
  const parse = (v: string) => {
    const [core = "", pre] = v.replace(/^v/, "").split("-", 2);
    return { parts: core.split(".").map((n) => Number.parseInt(n, 10) || 0), pre: pre ?? null };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
    const d = (x.parts[i] ?? 0) - (y.parts[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  if (x.pre === y.pre) return false;
  if (x.pre === null) return true;
  if (y.pre === null) return false;
  return x.pre > y.pre;
}

/** What runs, and how to update it: the answer before anything is asked. */
function baseOf(install: Install, checkedAt: string): UpdateStatus {
  return install.kind === "checkout"
    ? {
        install: "checkout",
        current: { version: "", commit: install.commit, date: install.date },
        latest: null,
        available: null,
        where: install.root,
        steps: ["git pull", "pnpm install", "pnpm build", "pnpm revonion stop"],
        checkedAt,
      }
    : {
        install: "package",
        current: { version: install.version },
        latest: null,
        available: null,
        steps: [`npm install -g ${PACKAGE}@latest`, "revonion stop"],
        checkedAt,
      };
}

async function checkCheckout(
  install: Extract<Install, { kind: "checkout" }>,
  options: UpdatesOptions,
  base: UpdateStatus
): Promise<UpdateStatus> {
  const get = options.fetch ?? fetch;
  const headers = {
    "accept": "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "revonion",
    ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
  };
  const compare = await get(`${GITHUB}/compare/${install.commit}...${REPOSITORY.branch}`, { headers });
  if (compare.ok) {
    const body = (await compare.json()) as { ahead_by: number; commits: GitHubCommit[] };
    const newest = body.commits.at(-1);
    return {
      ...base,
      latest: newest
        ? { commit: newest.sha, date: newest.commit.committer?.date ?? "", url: newest.html_url }
        : { commit: install.commit, date: install.date, url: `${REPOSITORY_URL}/commit/${install.commit}` },
      available: body.ahead_by > 0,
      behind: body.ahead_by,
      changes: body.commits.slice(-CHANGES).toReversed().map(commitOf),
    };
  }
  if (compare.status !== 404) return { ...base, error: `GitHub answered ${compare.status}.` };
  // GitHub doesn't know the commit (one made here and not pushed), or doesn't show the repository.
  const head = await get(`${GITHUB}/commits/${REPOSITORY.branch}`, { headers });
  if (!head.ok) {
    return {
      ...base,
      error: options.token
        ? `GitHub doesn't show ${REPOSITORY.owner}/${REPOSITORY.repo} to your account.`
        : `Without a GitHub token, GitHub doesn't show ${REPOSITORY.owner}/${REPOSITORY.repo}.`,
    };
  }
  const newest = (await head.json()) as GitHubCommit;
  return {
    ...base,
    latest: { commit: newest.sha, date: newest.commit.committer?.date ?? "", url: newest.html_url },
    error: "This checkout's commit isn't on GitHub (it has commits of its own), so how far behind it is can't be told.",
  };
}

async function checkPackage(
  install: Extract<Install, { kind: "package" }>,
  options: UpdatesOptions,
  base: UpdateStatus
): Promise<UpdateStatus> {
  const response = await (options.fetch ?? fetch)(`https://registry.npmjs.org/${PACKAGE}/latest`, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    return {
      ...base,
      error: response.status === 404 ? "npm doesn't have Revonion yet." : `npm answered ${response.status}.`,
    };
  }
  const { version } = (await response.json()) as { version: string };
  return {
    ...base,
    latest: { version, url: `https://www.npmjs.com/package/${PACKAGE}` },
    available: newer(version, install.version),
  };
}

/** The answer of the last check, kept for a while; a check at the same moment as another waits for it. */
export class Updates {
  readonly #options: UpdatesOptions;
  #last: { at: number; status: UpdateStatus } | null = null;
  #running: Promise<UpdateStatus> | null = null;

  constructor(options: UpdatesOptions) {
    this.#options = options;
  }

  /** Whether a newer Revonion is out; `fresh` asks again now. */
  status(fresh = false): Promise<UpdateStatus> {
    const now = (this.#options.now ?? Date.now)();
    const last = this.#last;
    if (!fresh && last && now - last.at < (last.status.error ? RETRY_AFTER_MS : CHECK_EVERY_MS)) {
      return Promise.resolve(last.status);
    }
    this.#running ??= this.#check(new Date(now).toISOString())
      .then((status) => {
        this.#last = { at: now, status };
        return status;
      })
      .finally(() => {
        this.#running = null;
      });
    return this.#running;
  }

  async #check(checkedAt: string): Promise<UpdateStatus> {
    const { install } = this.#options;
    const base = baseOf(install, checkedAt);
    try {
      return install.kind === "checkout"
        ? await checkCheckout(install, this.#options, base)
        : await checkPackage(install, this.#options, base);
    } catch (error) {
      return {
        ...base,
        error: `${install.kind === "checkout" ? "GitHub" : "npm"} can't be reached: ${(error as Error).message}`,
      };
    }
  }
}
