# AI analyzer: design proposal

> Status: the **Claude Code runtime** with the map, investigate and edit passes, anchor checks and cost records is implemented (`packages/engine/src/ai/`, `generate --ai`). Not yet: feedback checks (round ≥ 2), the content-hash cache across rounds, the API runtime. It plugs into the `Analyzer` interface in `packages/engine/src/analyzer.ts`, which the basic analyzer already implements.

## What it has to deliver

From the facts the engine already collects (PR, diff, proofs, dependencies, CI checks, screenshots, the checkout), produce the judgment part of a bundle:

- **Groups**: hunks sorted into meaningful slices across files, tests with their code, in an order that tells the story. Each group with a summary, an outline (layer 2), and triage `routine` or `needs-you` (never `verified-harmless`: only the engine proves that).
- **Layers**: big-picture explanation, stated intent vs. delivered, scope notes, flow/sequence diagrams; architecture explanation; details explanation and blind spots.
- **Questions**: scope, risk, pattern, atypical, evidence, feedback, each with neutral context, concrete options, and anchors into the code. Each option says what it means for the output: `fine` (nothing to tell the author) or `change` (becomes a review comment).
- **Feedback checks** (round ≥ 2): for each earlier review thread, whether and how it was addressed.

## Principles

1. **Grounded, not generated.** The model points at code (path and line range); the engine checks that the range exists and copies the code itself. A claim whose anchor doesn't resolve is dropped. The model never writes code into the bundle, so it can't make up a "typical" snippet.
2. **As many questions as the PR needs, no more.** There's no fixed number per layer: PRs differ in size, and skipping half of what matters helps no one. Zero questions is a valid outcome. Noise is still the enemy: the edit pass merges duplicates and drops questions that don't need a human, but never cuts by count.
3. **Neutral framing.** Context states facts and both sides. "Is this fine?" isn't a question; options are concrete ("Add an idempotency key" / "Provider deduplicates").
4. **Deterministic first.** Anything git or GitHub can answer is already a fact in the input; the model doesn't redo it.
5. **Cheap rounds.** Unchanged groups (same `contentHash`) reuse last round's analysis without any call.

## Pipeline

```
facts (engine) ─▶ 1 map ─▶ 2 investigate (per needs-you group, parallel) ─▶ 3 edit ─▶ bundle
                               ▲
                 round ≥ 2: 4 feedback checks (per review thread, parallel)
```

### 1 · Map (one call, no tools)

Input: PR description, linked issues, file list with proofs, the full diff (proven-harmless files only listed, not shown), dependency changes, CI results.
Output (structured): groups with their hunk ids and reading order, first-guess triage per group, big-picture layer (stated intent, delivered, scope notes), diagrams as nodes/edges with group links, and scope questions.

Most of the big picture needs only the diff, which is why this pass doesn't explore. The engine checks that every hunk sits in exactly one group (`findReferenceProblems` already does this) and retries once with the errors, otherwise falls back to the basic grouping for the unassigned hunks.

### 2 · Investigate (one agent loop per `needs-you` group, in parallel)

The only place the model explores the repository. Per group it answers:
- What could go wrong here (risk), with which category?
- Does this introduce a pattern others will copy, and how is it done elsewhere (find the existing code)?
- What is atypical compared to the repository's conventions (find the typical code)?
- What does the evidence (tests, CI) actually prove, and what not (blind spots)?
- An outline of the group's structure (layer 2), and whether it is actually `routine`.

Tools: on the Claude Code runtime its own read-only `Read`, `Grep` and `Glob` (the engine passes each changed file's recent history as a fact); on the API runtime these, executed by the engine without a shell, confined to the repository root:

| Tool | What it does | Limits |
|---|---|---|
| `read_file(path, startLine?, endLine?)` | File content with line numbers, at the PR's head | 400 lines per call |
| `grep(pattern, pathGlob?)` | `git grep -n` over tracked files | 100 matches |
| `list_files(dir)` | Tracked files under a directory | 300 entries |
| `file_history(path)` | Last commits touching a file (`git log --oneline`) | 15 commits |

A group gets at most ~20 tool calls (a task budget), then must answer. The answer is structured output: questions with anchors as `{path, startLine, endLine}`, existing/typical code as anchors too (the engine turns them into snippets).

### 3 · Edit (one call, no tools)

All candidate questions across groups and layers, and the scope notes. The pass first names the distinct choices behind the candidates (which candidates belong to each, which other choice settles it, whether an experienced reviewer would really ask a human about it), then writes the decisions; small things that need no decision become "worth a glance" notes under the details explanation. **One decision per underlying choice.** Candidates that look at the same choice from different sides (a scope note, a structural question, its consequences in the code) become one decision, on the outermost layer where a reviewer can make it, with options covering the variants and each consequence named in its context; it keeps all of their anchors. Decisions are independent, because the review is read once from start to finish: when answering one would settle another, they are merged, or only the deciding one is asked. Scope notes a decision covers are dropped. Then drop what doesn't need a human, order by importance, and write the architecture and details explanations and blind spots. Deterministic checks first (anchor validation), the model for merging, wording and ordering.

### 4 · Feedback checks (round ≥ 2)

Per review thread from GitHub (the engine fetches threads and the code they were about, then and now): verdict `addressed / partially-addressed / not-addressed / addressed-differently / unclear` with an explanation. Small and independent, so cheap and parallel.

## Where the model runs

The same analyzer (passes, prompts, schemas, anchor checks) runs on two **runtimes**, chosen per run:

| Runtime | How it reaches Claude | Billed to | For |
|---|---|---|---|
| **Claude Code** (first) | Runs the user's own installed, unmodified `claude` CLI headless (`claude -p`) as a subprocess | Whatever that Claude Code is signed in with: the user's **subscription**, or an API key | Local runs, the standalone app, weltmaschine (all on the user's machine); CI with an API key |
| **API** | Our own tool loop on `@anthropic-ai/sdk` (Apache-2.0) | An API key | Setups without Claude Code |

Both work locally, in the standalone app, inside weltmaschine and as a CI step.

### Claude Code runtime

- `claude -p --output-format json --json-schema <schema>`: the validated result comes back as `structured_output`; the run's `total_cost_usd`, `usage` and `modelUsage` come with it.
- **Read-only:** `--tools "Read,Grep,Glob"` for the investigate pass and no tools at all for map and edit, `--permission-mode dontAsk`, run in the checkout. No shell, no edits.
- **The checkout is untrusted** (it's someone's PR), so nothing in it may run or steer the model: `--safe-mode` skips its CLAUDE.md, hooks, skills, agents and MCP servers (and keeps the sign-in, unlike `--bare`); `--restricted` removes every tool that runs code and confines file access to the checkout; `--strict-mcp-config` loads no MCP servers. A live test (`ONION_REVIEW_LIVE=1`) runs against a checkout with a hook, an MCP server and a hijacking CLAUDE.md and proves none of them ran or steered the answer.
- **Credentials:** onion-review never reads, stores or passes on Claude credentials and has no login of its own; Claude Code signs itself in. With `ANTHROPIC_API_KEY` set, `claude -p` uses the key, so subscription runs need it unset. In CI an API key secret (or the official `anthropics/claude-code-action`); Anthropic's docs recommend API keys over a personal subscription token for shared CI.
- Licensing: the CLI isn't a dependency of onion-review (not bundled, not linked); each user installs Claude Code and accepts its terms. The Claude Agent SDK is proprietary and therefore not used.

### API runtime

- **SDK:** `@anthropic-ai/sdk` (Apache-2.0), our own tool loop with the four read-only tools above.
- **JSON out:** structured outputs (`output_config.format` with a schema), not forced tool calls.
- **Streaming** with `finalMessage()` for long turns; handle `stop_reason` `refusal` and `max_tokens` before reading content.
- **Prompt caching:** one stable prefix (system prompt, tool definitions, then the PR context) shared by every call of a round; group-specific instructions after the cache breakpoint. Verify with `usage.cache_read_input_tokens`.
- **Credentials:** standard SDK resolution (`ANTHROPIC_API_KEY`); in CI a secret.

### Both runtimes

- **Model configurable** per run and per pass (`--model` / `model`); default `claude-opus-5-5`, effort `high` for investigate, `medium` for map and edit.
- **Cost recorded per run:** model, tokens and cost of every pass go into the round's state, so real runs answer the cost question. Claude Code's `total_cost_usd` is an estimate from a price table, not the bill (and may mean little on a subscription); the API runtime computes it from `usage`.
- **Cost target** for a first run: up to about **$5 per 1,000 changed lines**. A run shows its estimate before it starts and can be capped (`--max-budget-usd` on Claude Code).

## Rough cost (to be measured, not promised)

A PR with ~1,500 changed lines: the diff is ~20k tokens, the shared prefix ~25k. At Opus 5.5 prices ($4 / $20 per 1M tokens, cached reads $0.20):

| Pass | Calls | Estimate |
|---|---|---|
| Map | 1 (25k in, ~6k out incl. thinking) | ~$0.25 |
| Investigate | ~5 groups × ~8 turns (prefix cached; new tool results and output per turn) | ~$2 |
| Edit | 1 | ~$0.15 |
| **Round 1** | | **~$2.50** |
| Later rounds | only changed groups + feedback checks | typically well under $1 |

Sonnet 5.5 costs half that per token. Whether it's good enough is a measurement question. Every number here gets replaced by the recorded cost of real runs.

## Quality: how we know it's good

Following the Anthropic article: **incidents become evals.** Start with ~10 real PRs where we know what a reviewer should have asked (reverted PRs, bugs found later, review comments that mattered). For each: does the review ask the known question, how many questions in total (noise), are the anchors right, is the framing neutral. Graded by hand at first; every prompt change gets measured against this set.

## Decisions

- **Code may be sent to Anthropic** for the repositories under review.
- **Runtimes:** Claude Code first (subscription or API key), the API runtime next; all modes supported in the end: local, standalone app, weltmaschine, CI.
- **Model** configurable; **cost** recorded per run; up to ~$5 per 1,000 changed lines is acceptable for a first run.
- **Questions:** no budget per layer; zero is a valid outcome.
- **Open:** whether offering subscription runs in a published onion-review is within Anthropic's terms. Their docs allow a user signing in to the unmodified Claude Code with their own subscription, and don't allow third-party products to offer Claude.ai login or route requests through users' plans. To settle with Anthropic before publishing.

## First real run

Commit `78dae17` (line comments, ~980 changed lines, written by AI): 7 groups, 3 investigated, 13 candidate questions edited down to 10, about 3 minutes and an estimated $1.66 on Opus 5.5. The questions included the bugs a later review found by hand: comments on the old side vanishing in unified view, drafts discarded without warning, drags crossing into another view, missing tests for the side mapping. Every anchor resolved.

## Remaining steps

1. First real runs: measure cost and quality on the eval PRs, then tune the prompts.
2. Content-hash cache across rounds; feedback checks.
3. API runtime: tool sandbox (path confinement, limits) and our own loop, same passes.
