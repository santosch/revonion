# Evaluating the analysis

The AI analysis is a model judging code, so two runs on the same commit never say exactly the same. `@revonion/eval` (`packages/eval`) measures how far apart they are, and whether they find what reviewers found. Every change to the analysis's prompts or passes should be checked with it.

```sh
pnpm eval run my-case.json --runs 3                                 # review the case's commit 3 times, then compare
pnpm eval run acme/shop#123 --runs 3                                # any PR at its head, with nothing expected
pnpm eval compare <dir> [--rematch]                                 # compare the runs in <dir> again
pnpm eval compare <dir>... --out <dir> [--candidates]               # several versions of one case as one pool
pnpm eval summary <dir>...                                          # several evaluations side by side
pnpm eval stats <bundle.json>... [--pages]                          # what a reviewer reads in one review
```

An evaluation lives in a folder, by default `eval/<case>-<time>/` in Revonion's storage: `run-<n>/bundle.json` per run (with `meta.json`: how long it took, and `passes.json`: every pass's answer, to see whether a finding was never found or dropped by the edit pass), `case.json`, `matching.json`, `evaluation.json` and `report.md`. Runs already in the folder are kept, so `run` with the same `--out` goes on where it stopped, at the commit written into `case.json` before the first run. A run that fails doesn't stop the others; the report compares those that finished.

## Runs

Each run reviews the PR the way the app does on this machine: a checkout of the commit from Revonion's cache and the AI analysis through the user's Claude Code, or Codex with `--agent codex`. Every run is a first round at the case's commit (a case pins one, since what reviewers raised belongs to a commit). The PR's conversations are left out, because they would tell the analysis what reviewers already found.

## Cases

A case is a JSON file, kept wherever you like, that names the PR, the commit and the findings reviewers raised on that commit: comments by people, by other review bots, and what the reviewer sent after an earlier review. They are the known issues a run should find. Cases come from your own PRs, so they stay out of this repository:

```json
{
  "name": "shop-482-retry",
  "pr": { "owner": "acme", "repo": "shop", "number": 482 },
  "commit": "<the commit the findings were raised on>",
  "expected": [
    {
      "id": "e1",
      "text": "src/payments/retry.ts: retries without an idempotency key can charge twice",
      "source": "a reviewer's comment"
    }
  ]
}
```

## Comparing

The runs' decisions, warnings and mismatches go to the model in one list (always through Claude Code, whichever agent made the runs, so evaluations of both compare alike). It groups them into issues: findings of different runs that are about the same problem in the code, however they're worded or framed. A finding that raises several separate problems, such as one decision about the proof that names several gaps, counts for each of them, so a review that merges them doesn't look as if it lost them. It weights each issue (high: must be known before merging; medium: worth raising; low: minor). And it says which findings cover each expected one. The matching is saved and reused until the runs or the expected findings change.

`report.md` then shows, first, **the reviewer's part**: what the review is for, a human only where a human is needed.
- per point a human is needed for (whether to build it, risky code, patterns, evidence), the share of runs with a decision about it, as the review labels its decisions (`atypical` counts as a pattern);
- **same triage**: of the hunks two runs see (not proven harmless in both), the share both give the same level (needs you, routine, trivial);
- **same decisions**: of the issues two runs raise as decisions, the share both raise as decisions;
- **changed lines needing you**: the share of the code to go through that is in groups needing the reviewer, i.e. how much of the PR the review asks the reviewer to read closely;
- **expected findings led to**: an expected finding counts when the review takes the reviewer to it: a decision, a mismatch, or a warning in a group that needs the reviewer (a warning in a routine group is passed by).

With several evaluations pooled (`compare <dir> <dir> --out <dir>`), this part has a row per version, each labelled with its evaluation's parent folder (`v2` for `v2/<case>`), or its own folder when those are the same.

Then, for all runs:
- each run's numbers: decisions (and per point), warnings, mismatches, groups, changed lines needing you, words, minutes to read, cost, time taken;
- **agreement between runs**: of the issues two runs raise, the share both raise (mean over pairs);
- how many issues every run raises, and how many only one run;
- per weight, how many issues every run raises: high-weight issues should come up every time;
- **same form**: whether an issue comes up the same way (as a decision, or as a warning) in every run;
- **grouping**: how alike the runs group the code (pairs of hunks together or apart in both runs);
- per expected finding, which runs found it, and per run the share it found and the share it led the reviewer to;
- **dropped while editing**: how often a pass proposed an issue that the run's review doesn't raise (it needs `--candidates`);
- with several versions pooled, **by version**: of the issues at least a quarter of all runs found (the agreed ones), the share each version's runs raise, the share its passes found (raised or only proposed), the same for the high-weight ones, and its cost per run.

Where there is nothing to compare (one run, no agreed issues), a figure shows as "–".
