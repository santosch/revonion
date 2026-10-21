# AI analyzer: design proposal

> Status: **proposal for discussion**, nothing implemented yet. It plugs into the `Analyzer` interface in `packages/engine/src/analyzer.ts`, which the basic analyzer already implements.

## What it has to deliver

From the facts the engine already collects (PR, diff, proofs, dependencies, CI checks, screenshots, the checkout), produce the judgment part of a bundle:

- **Groups**: hunks sorted into meaningful slices across files, tests with their code, in an order that tells the story. Each group with a summary, an outline (layer 2), and triage `routine` or `needs-you` (never `verified-harmless`: only the engine proves that).
- **Layers**: big-picture explanation, stated intent vs. delivered, scope notes, flow/sequence diagrams; architecture explanation; details explanation and blind spots.
- **Questions**: scope, risk, pattern, atypical, evidence, feedback, each with neutral context, concrete options, and anchors into the code. Each option says what it means for the output: `fine` (nothing to tell the author) or `change` (becomes a review comment).
- **Feedback checks** (round ≥ 2): for each earlier review thread, whether and how it was addressed.

## Principles

1. **Grounded, not generated.** The model points at code (path and line range); the engine checks that the range exists and copies the code itself. A claim whose anchor doesn't resolve is dropped. The model never writes code into the bundle, so it can't make up a "typical" snippet.
2. **Few questions, ranked.** A hard budget per layer (proposal: 3 / 5 / 8). The editor pass cuts by priority. Noise is the enemy.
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

Tools (read-only, executed by the engine without a shell, confined to the repository root):

| Tool | What it does | Limits |
|---|---|---|
| `read_file(path, startLine?, endLine?)` | File content with line numbers, at the PR's head | 400 lines per call |
| `grep(pattern, pathGlob?)` | `git grep -n` over tracked files | 100 matches |
| `list_files(dir)` | Tracked files under a directory | 300 entries |
| `file_history(path)` | Last commits touching a file (`git log --oneline`) | 15 commits |

A group gets at most ~20 tool calls (a task budget), then must answer. The answer is structured output: questions with anchors as `{path, startLine, endLine}`, existing/typical code as anchors too (the engine turns them into snippets).

### 3 · Edit (one call, no tools)

All candidate questions across groups: dedupe (same issue found from two groups), enforce the per-layer budget by priority, check neutral framing and concrete options, write the architecture and details explanations and blind spots. Deterministic checks first (anchor validation, budget), the model only for wording and ranking.

### 4 · Feedback checks (round ≥ 2)

Per review thread from GitHub (the engine fetches threads and the code they were about, then and now): verdict `addressed / partially-addressed / not-addressed / addressed-differently / unclear` with an explanation. Small and independent, so cheap and parallel.

## Using the Claude API

- **SDK:** `@anthropic-ai/sdk` (MIT). Our own tool loop, since we only need four read-only tools and full control over limits, rather than the Claude Agent SDK (Commercial Terms, which sit badly with AGPL, see ARCHITECTURE.md §8).
- **Model:** `claude-opus-5-5` by default (thinking is always on; depth via `output_config.effort`, whose default is `medium` on this model). Proposal: `high` for investigate, `medium` for map and edit. Model and effort configurable per pass, so cheaper setups are a config change.
- **JSON out:** structured outputs (`output_config.format` with a schema), not forced tool calls. On Opus 5.5 forced `tool_choice` returns a 400, and structured outputs are the documented way to get JSON back.
- **Streaming** with `finalMessage()` for long turns; handle `stop_reason` `refusal` and `max_tokens` before reading content. Server-side refusal fallbacks (`fallbacks: "default"`) on by default.
- **Prompt caching:** one stable prefix (system prompt, tool definitions, then the PR context: description, file list, diff) shared by every call of a round. The map pass writes the cache; the parallel investigations read it at a tenth of the price. Group-specific instructions go after the cache breakpoint. Verify with `usage.cache_read_input_tokens`.
- **Token counting** (`messages.countTokens`) before a run to show the expected cost, and to refuse PRs whose diff doesn't fit sensibly (we can then fall back to per-group context).
- **Credentials:** standard SDK resolution (`ANTHROPIC_API_KEY`, or an `ant auth login` profile); in CI a secret.

## Rough cost (to be measured, not promised)

A PR with ~1,500 changed lines: the diff is ~20k tokens, the shared prefix ~25k. At Opus 5.5 prices ($4 / $20 per 1M tokens, cached reads $0.20):

| Pass | Calls | Estimate |
|---|---|---|
| Map | 1 (25k in, ~6k out incl. thinking) | ~$0.25 |
| Investigate | ~5 groups × ~8 turns (prefix cached; new tool results and output per turn) | ~$2 |
| Edit | 1 | ~$0.15 |
| **Round 1** | | **~$2.50** |
| Later rounds | only changed groups + feedback checks | typically well under $1 |

Sonnet 5.5 costs half that per token. Whether it's good enough is a measurement question. Every number here gets replaced by real `usage` data in the first runs.

## Quality: how we know it's good

Following the Anthropic article: **incidents become evals.** Start with ~10 real PRs where we know what a reviewer should have asked (reverted PRs, bugs found later, review comments that mattered). For each: does the review ask the known question, how many questions in total (noise), are the anchors right, is the framing neutral. Graded by hand at first; every prompt change gets measured against this set.

## Decisions needed

1. **Own tool loop on the MIT SDK** (recommended) **or the Claude Agent SDK?**
2. **Sending code to the Anthropic API:** fine for the repositories you want to review? This needs a clear answer before the first run on company code.
3. **Cost per review:** what's acceptable? This decides model and effort defaults.
4. **Question budget per layer:** 3 / 5 / 8 as a start?
5. **Where the AI runs:** locally with your key, in CI with a secret, or both (both work with the same code).

## Implementation steps (once decided)

1. Tools + sandbox (path confinement, limits) with tests: no API needed.
2. Anchor validation and snippet extraction (engine side) with tests.
3. Map pass with structured output, against a recorded fixture.
4. Investigate loop with task budget, then edit pass.
5. Content-hash cache across rounds; feedback checks.
6. First real runs: measure cost and quality on the eval PRs, then tune.
