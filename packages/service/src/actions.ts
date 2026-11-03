import { Octokit } from "@octokit/rest";
import { nextRound, StateDir } from "@onion-review/engine";
import { parseBundle, type PrRef, type ReviewBundle } from "@onion-review/schema";
import { unzipSync } from "fflate";

// Generating in GitHub Actions: start the workflow onion-review ships (workflows/onion-review.yml,
// copied into the repository), follow the run, and take its bundle from the run's artifact.

export const WORKFLOW_FILE = "onion-review.yml";
export const ARTIFACT_NAME = "onion-review-bundle";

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
}

export function octokitActions(token: string): ActionsApi {
  const octokit = new Octokit({ auth: token, userAgent: "onion-review" });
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
      const run = data.workflow_runs.find((r) => (r.name ?? r.display_title).includes(request));
      return run ? asRun(run) : null;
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
  model?: string;
  maxCostUsd?: number;
  stateDir: string;
  log: (message: string) => void;
  /** How long to wait between looks at the run (default: 10 s). */
  pollMs?: number;
  /** Gives up on a run after this long (default: 60 min). */
  timeoutMs?: number;
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The review bundle in an artifact's zip: the round file the workflow uploaded. */
export function bundleFromZip(zip: Uint8Array): unknown {
  const files = unzipSync(zip);
  const name = Object.keys(files).find((path) => /round-\d+\.json$/.test(path));
  if (!name) throw new Error("The run's artifact has no review in it.");
  return JSON.parse(new TextDecoder().decode(files[name]));
}

/** Runs the analysis of a PR in GitHub Actions and keeps its bundle here, as the PR's next round. */
export async function generateInActions(api: ActionsApi, pr: PrRef, options: ActionsOptions): Promise<ReviewBundle> {
  const { log, request } = options;
  const pollMs = options.pollMs ?? 10_000;
  const deadline = Date.now() + (options.timeoutMs ?? 60 * 60 * 1000);
  const since = new Date(Date.now() - 60_000); // the run's clock and ours may differ a little
  const ref = await api.defaultBranch(pr.owner, pr.repo);
  log(`Starting the onion-review workflow on ${pr.owner}/${pr.repo} (${ref})…`);
  await api
    .dispatch(pr.owner, pr.repo, ref, {
      "pr": String(pr.number),
      "request": request,
      "model": options.model ?? "",
      "max-cost": options.maxCostUsd === undefined ? "" : String(options.maxCostUsd),
    })
    .catch((error: unknown) => {
      const status = (error as { status?: number }).status;
      throw new Error(
        status === 404
          ? `${pr.owner}/${pr.repo} has no ${WORKFLOW_FILE} workflow on ${ref}. Copy it from onion-review's workflows/ folder.`
          : `Couldn't start the workflow: ${(error as Error).message}`
      );
    });

  let run: WorkflowRun | null = null;
  while (!run) {
    if (Date.now() > deadline) throw new Error("The workflow run didn't show up.");
    await wait(pollMs);
    run = await api.findRun(pr.owner, pr.repo, request, since);
  }
  log(`Running in GitHub Actions: ${run.url}`);
  let status = run.status;
  while (run.status !== "completed") {
    if (Date.now() > deadline) throw new Error(`The run took too long: ${run.url}`);
    await wait(pollMs);
    run = await api.run(pr.owner, pr.repo, run.id);
    if (run.status !== status) log(`  ${run.status.replace(/_/g, " ")}`);
    status = run.status;
  }
  if (run.conclusion !== "success") throw new Error(`The run ended with "${run.conclusion}": ${run.url}`);

  const zip = await api.artifact(pr.owner, pr.repo, run.id, ARTIFACT_NAME);
  if (!zip) throw new Error(`The run has no ${ARTIFACT_NAME} artifact: ${run.url}`);
  const parsed = parseBundle(bundleFromZip(zip));
  if (!parsed.ok) throw new Error(`The run's review isn't valid: ${parsed.error}`);
  const bundle = parsed.value;
  if (bundle.pr.owner !== pr.owner || bundle.pr.repo !== pr.repo || bundle.pr.number !== pr.number) {
    throw new Error("The run's review is about another PR.");
  }
  // The run starts without earlier rounds; here it takes its place after them.
  const state = new StateDir(options.stateDir);
  const numbered = { ...bundle, round: nextRound(await state.latest(pr), bundle.pr.headSha) };
  await state.save(numbered);
  return numbered;
}
