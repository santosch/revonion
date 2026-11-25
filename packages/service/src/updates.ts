import { PACKAGE, REPOSITORY } from "@revonion/engine";
import type { RevonionCommit, UpdateStatus } from "@revonion/schema";

// Whether a newer Revonion is out than the one running. A checkout of the repository asks GitHub
// how many commits its main branch has that the checkout's commit hasn't (the repository may be
// private, so with the reviewer's token); the npm package asks npm for its latest version. Asked
// at most every few hours, unless the reviewer asks to check now.

/** How Revonion runs here. */
export type Install =
  /** A checkout of the repository: where it is, its branch, and its commit when the server started. */
  | { kind: "checkout"; root: string; branch: string; commit: string; date: string }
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
  // x.y.z, then the pre-release after the first "-" (build metadata after "+" doesn't count).
  const parse = (v: string) => {
    const plain = v.replace(/^v/, "").split("+")[0] ?? "";
    const dash = plain.indexOf("-");
    const core = dash < 0 ? plain : plain.slice(0, dash);
    return {
      parts: core.split(".").map((n) => Number.parseInt(n, 10) || 0),
      pre: dash < 0 ? null : plain.slice(dash + 1).split("."),
    };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
    const d = (x.parts[i] ?? 0) - (y.parts[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  if (x.pre === null || y.pre === null) return x.pre === null && y.pre !== null;
  // Pre-releases part by part: numbers as numbers and before words, words by their characters, and
  // more parts after the same ones are newer.
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined || q === undefined) return q === undefined;
    if (p === q) continue;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) return Number(p) > Number(q);
    if (pn !== qn) return qn;
    return p > q;
  }
  return false;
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
        // On another branch, pulling would update that one, not bring main in.
        steps: [
          ...(install.branch === REPOSITORY.branch ? [] : [`git switch ${REPOSITORY.branch}`]),
          "git pull",
          "pnpm install",
          "pnpm build",
          "pnpm revonion stop",
        ],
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
  // How many commits main has that the checkout hasn't (one commit of the list is enough: the count
  // is the answer; the list is oldest first and ends after 250).
  const compare = await get(`${GITHUB}/compare/${install.commit}...${REPOSITORY.branch}?per_page=1`, { headers });
  if (compare.ok) {
    const { ahead_by: behind } = (await compare.json()) as { ahead_by: number };
    if (behind === 0) {
      return {
        ...base,
        latest: { commit: install.commit, date: install.date, url: `${REPOSITORY_URL}/commit/${install.commit}` },
        available: false,
        behind,
        changes: [],
      };
    }
    // The newest commits on main, newest first: what's new.
    const list = await get(`${GITHUB}/commits?sha=${REPOSITORY.branch}&per_page=${Math.min(behind, CHANGES)}`, {
      headers,
    });
    if (!list.ok) return { ...base, available: true, behind, error: `GitHub answered ${list.status}.` };
    const newest = (await list.json()) as GitHubCommit[];
    const head = newest[0];
    return {
      ...base,
      latest: head ? { commit: head.sha, date: head.commit.committer?.date ?? "", url: head.html_url } : null,
      available: true,
      behind,
      changes: newest.map(commitOf),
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
