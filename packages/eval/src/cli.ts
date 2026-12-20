import { existsSync, readdirSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { claudeCodeRuntime, DEFAULT_MODEL, revonionHome, type PassAnswer } from "@revonion/engine";
import { isAgent, parseBundle } from "@revonion/schema";
import { candidatesOf, findingsOf } from "./findings.ts";
import { matchFindings, type Matching } from "./match.ts";
import { evaluate, type Evaluation, type RunResult } from "./metrics.ts";
import { reportMarkdown, summaryMarkdown } from "./report.ts";
import { generateRuns, type EvalCase } from "./run.ts";
import { readingStats } from "./stats.ts";

const USAGE = `How alike Revonion's reviews of the same PR are, run after run.

  pnpm eval run <case.json | owner/repo#number> [--runs 3] [--parallel 3] [--out <dir>] [--model <id>]
                [--investigations <n>] [--max-cost <usd>] [--agent claude-code|codex]
      Reviews the PR (at the case's commit, else its head) that many times, then compares the runs.
      Runs already in <dir> are kept, so an evaluation that stopped can go on.
  pnpm eval compare <dir>... [--out <dir>] [--candidates] [--rematch]
      Compares the runs in <dir> again and writes report.md there (the matching is reused unless --rematch).
      Several evaluations of one case are compared as one pool, each run labelled with its evaluation's
      folder (e.g. v2/<case>); the report then goes to --out. --candidates matches what the passes
      proposed too, to show what the reviews dropped.
  pnpm eval summary <dir>...
      The key numbers of several evaluations side by side, e.g. before and after a prompt change.
  pnpm eval stats <bundle.json>... [--pages]
      What a reviewer reads in a review: pages, words, minutes, and how much is said twice.

Evaluations go to <dir>, by default Revonion's storage under eval/. A case is a JSON file of your own (see docs/evaluation.md).`;

const PR = /^([\w.-]+)\/([\w.-]+)#(\d+)$/;

async function readCase(spec: string): Promise<EvalCase> {
  const pr = PR.exec(spec);
  if (pr) {
    return {
      name: `${pr[1]}-${pr[2]}-${pr[3]}`,
      pr: { owner: pr[1]!, repo: pr[2]!, number: Number(pr[3]) },
      expected: [],
    };
  }
  return JSON.parse(await readFile(spec, "utf8")) as EvalCase;
}

/** A finished run, with what its passes answered (when the run kept them). */
interface StoredRun extends RunResult {
  passes: PassAnswer[];
}

async function readRuns(dir: string): Promise<StoredRun[]> {
  const runs: StoredRun[] = [];
  for (const entry of readdirSync(dir).filter((e) => /^run-\d+$/.test(e))) {
    const file = join(dir, entry, "bundle.json");
    if (!existsSync(file)) continue;
    const parsed = parseBundle(JSON.parse(await readFile(file, "utf8")));
    if (!parsed.ok) throw new Error(`${file} isn't a valid review: ${parsed.error}`);
    const read = async <T>(name: string, fallback: T) =>
      JSON.parse(await readFile(join(dir, entry, name), "utf8").catch(() => JSON.stringify(fallback))) as T;
    const meta = await read<{ durationMs?: number }>("meta.json", {});
    runs.push({
      run: Number(entry.slice(4)),
      bundle: parsed.value,
      durationMs: meta.durationMs ?? 0,
      passes: await read<PassAnswer[]>("passes.json", []),
    });
  }
  return runs.toSorted((a, b) => a.run - b.run);
}

/**
 * Compares the runs in `dirs` and writes the report to `out`. Several evaluations of the same case
 * are compared as one pool, each run labelled with its evaluation's folder (e.g. "v2" for
 * `v2/<case>`). With `candidates`, what the passes proposed is matched too, so the report shows
 * what a review dropped.
 */
async function compare(
  dirs: string[],
  out: string,
  { rematch, candidates }: { rematch: boolean; candidates: boolean }
): Promise<string> {
  const evalCase = JSON.parse(await readFile(join(dirs[0]!, "case.json"), "utf8")) as EvalCase;
  const pooled = dirs.length > 1;
  // Each evaluation's label is its parent folder's name (`v2` for `v2/<case>`), or its own when
  // those are the same (evaluations side by side in one folder).
  const parents = dirs.map((dir) => basename(dirname(resolve(dir))));
  const labels = new Set(parents).size === dirs.length ? parents : dirs.map((dir) => basename(resolve(dir)));
  const runs: StoredRun[] = [];
  for (const [i, dir] of dirs.entries()) {
    for (const r of await readRuns(dir)) {
      // Pooled runs are numbered anew; one evaluation's keep their folders' numbers.
      runs.push({ ...r, ...(pooled ? { run: runs.length + 1, label: labels[i]! } : {}) });
    }
  }
  if (runs.length === 0) throw new Error(`No finished runs in ${dirs.join(", ")}.`);
  const findings = runs.flatMap((r) => [
    ...findingsOf(r.bundle, r.run),
    ...(candidates ? candidatesOf(r.passes, r.run) : []),
  ]);
  await mkdir(out, { recursive: true });
  const matchingFile = join(out, "matching.json");
  // A matching holds for the same findings against the same expected ones.
  const ids = `${findings.map((f) => f.id).join(",")}|${JSON.stringify(evalCase.expected)}`;
  let matching: Matching | null = null;
  if (!rematch && existsSync(matchingFile)) {
    const saved = JSON.parse(await readFile(matchingFile, "utf8")) as Matching & { ids?: string };
    if (saved.ids === ids) matching = saved;
  }
  if (!matching) {
    console.error(`Matching ${findings.length} findings of ${runs.length} runs…`);
    matching = await matchFindings(findings, evalCase.expected, {
      runtime: claudeCodeRuntime(),
      model: DEFAULT_MODEL,
      cwd: out,
    });
    await writeFile(matchingFile, JSON.stringify({ ...matching, ids }, null, 2));
  }
  const evaluation = evaluate(runs, findings, matching, evalCase.expected);
  await writeFile(join(out, "evaluation.json"), JSON.stringify(evaluation, null, 2));
  if (pooled) await writeFile(join(out, "case.json"), JSON.stringify(evalCase, null, 2));
  const { owner, repo, number } = evalCase.pr;
  const head = [...new Set(runs.map((r) => r.bundle.pr.headSha.slice(0, 7)))].join(", ");
  const report = reportMarkdown(`${owner}/${repo}#${number} at ${head}: ${runs.length} runs`, evaluation);
  await writeFile(join(out, "report.md"), report);
  return report;
}

export async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      "runs": { type: "string", default: "3" },
      "parallel": { type: "string", default: "3" },
      "out": { type: "string" },
      "model": { type: "string" },
      "investigations": { type: "string" },
      "agent": { type: "string" },
      "max-cost": { type: "string" },
      "rematch": { type: "boolean", default: false },
      "candidates": { type: "boolean", default: false },
      "pages": { type: "boolean", default: false },
    },
  });
  switch (command) {
    case "run": {
      const spec = positionals[0];
      if (!spec) break;
      if (values.agent !== undefined && !isAgent(values.agent)) {
        console.error(`--agent must be claude-code or codex, got "${values.agent}"`);
        return 2;
      }
      const evalCase = await readCase(spec);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
      const out = resolve(values.out ?? join(revonionHome(), "eval", `${evalCase.name}-${stamp}`));
      await generateRuns(evalCase, {
        runs: Number(values.runs),
        parallel: Number(values.parallel),
        out,
        ...(values.model ? { model: values.model } : {}),
        ...(values.investigations ? { investigations: Number(values.investigations) } : {}),
        ...(isAgent(values.agent) ? { agent: values.agent } : {}),
        ...(values["max-cost"] ? { maxCostUsd: Number(values["max-cost"]) } : {}),
        log: (message) => console.error(message),
      });
      process.stdout.write(await compare([out], out, { rematch: false, candidates: false }));
      console.error(`\nThe evaluation is in ${out}`);
      return 0;
    }
    case "compare": {
      if (positionals.length === 0) break;
      const dirs = positionals.map((dir) => resolve(dir));
      if (dirs.length > 1 && !values.out) {
        console.error("Comparing several evaluations as one pool needs --out <dir> for the report.");
        return 2;
      }
      const options = { rematch: values.rematch, candidates: values.candidates };
      process.stdout.write(await compare(dirs, resolve(values.out ?? dirs[0]!), options));
      return 0;
    }
    case "summary": {
      if (positionals.length === 0) break;
      const rows = await Promise.all(
        positionals.map(async (dir) => ({
          name: basename(resolve(dir)),
          evaluation: JSON.parse(await readFile(join(dir, "evaluation.json"), "utf8")) as Evaluation,
        }))
      );
      process.stdout.write(summaryMarkdown(rows));
      return 0;
    }
    case "stats": {
      if (positionals.length === 0) break;
      for (const file of positionals) {
        const parsed = parseBundle(JSON.parse(await readFile(file, "utf8")));
        if (!parsed.ok) throw new Error(`${file} isn't a valid review: ${parsed.error}`);
        const b = parsed.value;
        const s = readingStats(b);
        const share = Math.round((100 * s.repeated) / Math.max(1, s.words));
        const lines = [
          `${b.pr.owner}/${b.pr.repo}#${b.pr.number} round ${b.round.number}`,
          `  ${s.changedLines} changed lines, ${s.pages.length} pages, ${s.words} words, ${s.minutes.toFixed(1)} min, ${s.repeated} words (${share}%) said elsewhere`,
          ...(values.pages ? s.pages.map((p) => `  ${String(p.words).padStart(5)}  ${p.name}`) : []),
        ];
        process.stdout.write(`${lines.join("\n")}\n`);
      }
      return 0;
    }
  }
  console.error(USAGE);
  return 2;
}
