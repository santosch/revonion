import { setTimeout as delay } from "node:timers/promises";
import { Octokit } from "@octokit/rest";
import { nextRound, StateDir, UNRELEASED, VERSION } from "@revonion/engine";
import { parseBundle, type AnalysisSettings, type PrRef, type ReviewBundle } from "@revonion/schema";
import { unzipSync } from "fflate";

// Generating in GitHub Actions: start the workflow revonion ships (workflows/revonion.yml,
// copied into the repository), follow the run, and take its bundle from the run's artifact.

export const WORKFLOW_FILE = "revonion.yml";
export const ARTIFACT_NAME = "revonion-bundle";

export interface WorkflowRun {
  id: number;
  url: string;
  status: string;
  conclusion: string | null;
}

/** What the runner needs from GitHub's Actions API; `octokitActions` is the real one. */
export interface ActionsApi {
  defaultBranch(owner: string, repo: string): Promise<string>;
  dispatch(owner: string, repo: string, ref: string, inputs: Record<string, string>): Promise<void>;
  /** The run started for a request, found by the request id in its name. */
  findRun(owner: string, repo: string, request: string, since: Date): Promise<WorkflowRun | null>;
  run(owner: string, repo: string, id: number): Promise<WorkflowRun>;
  /** The artifact's zip, or null if the run has none by that name. */
  artifact(owner: string, repo: string, runId: number, name: string): Promise<Uint8Array | null>;
  cancelRun(owner: string, repo: string, id: number): Promise<void>;
}

export function octokitActions(token: string, fetch: typeof globalThis.fetch = globalThis.fetch): ActionsApi {
  const octokit = new Octokit({ auth: token, userAgent: "revonion", request: { fetch } });
  const asRun = (run: { id: number; html_url: string; status: string | null; conclusion: string | null }) => ({
    id: run.id,
    url: run.html_url,
    status: run.status ?? "queued",
    conclusion: run.conclusion,
  });
  return {
    async defaultBranch(owner, repo) {
      return (await octokit.repos.get({ owner, repo })).data.default_branch;
    },
    async dispatch(owner, repo, ref, inputs) {
      await octokit.actions.createWorkflowDispatch({ owner, repo, workflow_id: WORKFLOW_FILE, ref, inputs });
    },
    async findRun(owner, repo, request, since) {
      const { data } = await octokit.actions.listWorkflowRuns({
        owner,
        repo,
        workflow_id: WORKFLOW_FILE,
        event: "workflow_dispatch",
        created: `>=${since.toISOString().slice(0, 19)}Z`,
        per_page: 30,
      });
      // The run's title (the workflow's run-name) carries the request; its name is the workflow's.
      const run = data.workflow_runs.find((r) => r.display_title.includes(request));
      return run ? asRun(run) : null;
    },
    async cancelRun(owner, repo, id) {
      await octokit.actions.cancelWorkflowRun({ owner, repo, run_id: id });
    },
    async run(owner, repo, id) {
      return asRun((await octokit.actions.getWorkflowRun({ owner, repo, run_id: id })).data);
    },
    async artifact(owner, repo, runId, name) {
      const { data } = await octokit.actions.listWorkflowRunArtifacts({ owner, repo, run_id: runId, name });
      const found = data.artifacts.find((a) => a.name === name && !a.expired);
      if (!found) return null;
      const zip = await octokit.actions.downloadArtifact({
        owner,
        repo,
        artifact_id: found.id,
        archive_format: "zip",
      });
      return new Uint8Array(zip.data as ArrayBuffer);
    },
  };
}

export interface ActionsOptions {
  request: string;
  settings: AnalysisSettings;
  stateDir: string;
  log: (message: string) => void;
  /** How long to wait between looks at the run (default: 10 s). */
  pollMs?: number;
  /** Gives up on a run after this long (default: 60 min). */
  timeoutMs?: number;
  /** Stops following the run, and cancels it on GitHub. */
  signal?: AbortSignal;
}

/** Failures in a row that following a run survives (GitHub's hiccups, a dropped connection). */
const TOLERATED = 5;

/**
 * Wraps the calls that follow a run: a failure gives undefined (try again later) unless it's the
 * TOLERATED-th in a row, which is thrown.
 */
function patience() {
  let failures = 0;
  return async <T>(call: () => Promise<T>): Promise<T | undefined> => {
    try {
      const result = await call();
      failures = 0;
      return result;
    } catch (error) {
      if (++failures >= TOLERATED) throw error;
      return undefined;
    }
  };
}

/** The review bundle in an artifact's zip: the round file the workflow uploaded. */
export function bundleFromZip(zip: Uint8Array): unknown {
  const files = unzipSync(zip);
  const name = Object.keys(files).find((path) => /round-\d+\.json$/.test(path));
  if (!name) throw new Error("The run's artifact has no review in it.");
  return JSON.parse(new TextDecoder().decode(files[name]));
}

/** Runs the analysis of a PR in GitHub Actions and keeps its bundle here, as the PR's next round. */
export async function generateInActions(api: ActionsApi, pr: PrRef, options: ActionsOptions): Promise<ReviewBundle> {
  const { log, request, signal } = options;
  // A wait that a cancel ends early, with the reason it was given.
  const wait = (ms: number) =>
    delay(ms, undefined, signal ? { signal } : {}).catch((error: unknown) => {
      signal?.throwIfAborted();
      throw error;
    });
  signal?.throwIfAborted();
  const pollMs = options.pollMs ?? 10_000;
  const deadline = Date.now() + (options.timeoutMs ?? 60 * 60 * 1000);
  // A dispatched run is listed within seconds; much later, it isn't coming.
  const showUpBy = Math.min(deadline, Date.now() + 5 * 60 * 1000);
  const patient = patience();
  const since = new Date(Date.now() - 60_000); // the run's clock and ours may differ a little
  const ref = await api.defaultBranch(pr.owner, pr.repo);
  signal?.throwIfAborted();
  log(`Starting the revonion workflow on ${pr.owner}/${pr.repo} (${ref})…`);
  await api
    .dispatch(pr.owner, pr.repo, ref, {
      "pr": String(pr.number),
      "request": request,
      "model": options.settings.model ?? "",
      "max-cost": options.settings.maxCostUsd === undefined ? "" : String(options.settings.maxCostUsd),
      // Only when set: a workflow copied before it had this input refuses inputs it doesn't know.
      ...(options.settings.style ? { style: options.settings.style } : {}),
      // The run makes the review with the same revonion as this one (a build from the repository
      // has no published version: the run takes the latest).
      ...(VERSION !== UNRELEASED ? { revonion: VERSION } : {}),
    })
    .catch((error: unknown) => {
      const status = (error as { status?: number }).status;
      throw new Error(
        status === 404
          ? `${pr.owner}/${pr.repo} has no ${WORKFLOW_FILE} workflow on ${ref}. Copy it from revonion's workflows/ folder.`
          : status === 422 && /unexpected inputs/i.test((error as Error).message)
            ? `The ${WORKFLOW_FILE} workflow on ${ref} of ${pr.owner}/${pr.repo} is older than this revonion. Copy it again from revonion's workflows/ folder.`
            : `Couldn't start the workflow: ${(error as Error).message}`
      );
    });

  let run: WorkflowRun | null = null;
  try {
    return await follow();
  } catch (error) {
    if (signal?.aborted) {
      // The run goes on (and costs) unless GitHub is told to stop it. Cancelled right after the
      // dispatch, it may not be listed yet: look for it a little longer.
      // (`run` is set inside follow(), which TypeScript doesn't see here.)
      let started = run as WorkflowRun | null;
      for (let look = 0; !started && look < 12; look++) {
        if (look > 0) await delay(Math.min(pollMs, 5000));
        started = await api.findRun(pr.owner, pr.repo, request, since).catch(() => null);
      }
      if (started) {
        await api.cancelRun(pr.owner, pr.repo, started.id).then(
          () => log(`Cancelled the run on GitHub: ${started.url}`),
          () => log(`Couldn't cancel the run on GitHub: ${started.url}`)
        );
      }
    }
    throw error;
  }

  async function follow(): Promise<ReviewBundle> {
    while (!run) {
      if (Date.now() > showUpBy) throw new Error("The workflow run didn't show up.");
      await wait(pollMs);
      run = (await patient(() => api.findRun(pr.owner, pr.repo, request, since))) ?? null;
    }
    log(`Running in GitHub Actions: ${run.url}`);
    let status = run.status;
    while (run.status !== "completed") {
      if (Date.now() > deadline) throw new Error(`The run took too long: ${run.url}`);
      await wait(pollMs);
      run = (await patient(() => api.run(pr.owner, pr.repo, run!.id))) ?? run;
      if (run.status !== status) log(`  ${run.status.replace(/_/g, " ")}`);
      status = run.status;
    }
    if (run.conclusion !== "success") throw new Error(`The run ended with "${run.conclusion}": ${run.url}`);

    const { id } = run;
    let zip = await patient(() => api.artifact(pr.owner, pr.repo, id, ARTIFACT_NAME));
    while (zip === undefined) {
      await wait(pollMs);
      zip = await patient(() => api.artifact(pr.owner, pr.repo, id, ARTIFACT_NAME));
    }
    if (!zip) throw new Error(`The run has no ${ARTIFACT_NAME} artifact: ${run.url}`);
    const parsed = parseBundle(bundleFromZip(zip));
    if (!parsed.ok) throw new Error(`The run's review isn't valid: ${parsed.error}`);
    const bundle = parsed.value;
    if (bundle.pr.owner !== pr.owner || bundle.pr.repo !== pr.repo || bundle.pr.number !== pr.number) {
      throw new Error("The run's review is about another PR.");
    }
    // The run starts without earlier rounds; here it takes its place after them.
    signal?.throwIfAborted();
    const state = new StateDir(options.stateDir);
    const numbered = { ...bundle, round: nextRound(await state.latest(pr), bundle.pr.headSha) };
    await state.save(numbered);
    return numbered;
  }
}
