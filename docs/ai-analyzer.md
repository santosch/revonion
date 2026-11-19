# AI analyzer

> Status: the **Claude Code** and **Codex runtimes** with the map, investigate, patterns, evidence, feedback, edit and polish passes, anchor checks, cost records and later rounds (unchanged groups kept, feedback checked) is implemented (`packages/engine/src/ai/`, `revonion generate`). Not yet: the API runtime. It plugs into the `Analyzer` interface in `packages/engine/src/analyzer.ts`, which the basic analyzer already implements.

## What it has to deliver

From the facts the engine already collects (PR, diff, proofs, dependencies, CI checks, screenshots, the checkout), produce the judgment part of a bundle:

- **Groups**: hunks sorted into meaningful slices across files, tests with their code, in an order that tells the story. Each group with a summary, an outline (layer 2), and triage `needs-you`, `routine` or `trivial` (never `verified-harmless`: only the engine proves that). `trivial` is narrow: it can't change what the program does (texts, translations, comments, docs, renames with every use updated, type-only changes); a changed value or a test is `routine`.
- **Big picture**: a short explanation (the reviewer reads the PR's description itself next to it), the **mismatches** between the description and the code (`unstated`: the code does it, the description doesn't say; `missing`: promised, not done; `different`: done otherwise), each one sentence linked to its groups, and flow/sequence diagrams.
- **Structure**: only what spans groups (new packages or modules, patterns, how the parts connect); empty when the groups say it all, always empty with one group.
- **Sections**: from 6 groups to go through, runs of consecutive groups get a section title (at least two groups each), shown as headings between the groups.
- **Warnings** next to the code: risks, small bugs and tests that prove less than they say, each anchored at its lines and written as the review comment to the author, so the reviewer reads exactly what would be sent. They need no decision; the reviewer dismisses them or sends them. A warning alone doesn't make a group need the reviewer: routine groups show theirs in their code too.
- **Questions**: scope, risk, pattern, atypical, evidence, feedback, each with neutral context, concrete options, and anchors into the code. Each option says what it means for the output: `fine` (nothing to tell the author) or `change` (becomes a review comment).
- **Feedback checks** (round ≥ 2): for each earlier review thread, whether and how it was addressed.

## Principles

1. **Grounded, not generated.** The model points at code (path and line range); the engine checks that the range exists and copies the code itself. A claim whose anchor doesn't resolve is dropped. The model never writes code into the bundle, so it can't make up a "typical" snippet.
2. **As many questions as the PR needs, no more.** PRs differ in size, and skipping half of what matters helps no one; zero questions is a fine outcome. Noise is still the enemy: the edit pass merges what belongs together and drops what doesn't need a human.
3. **Neutral framing.** Context states facts and both sides. "Is this fine?" isn't a question; options are concrete ("Add an idempotency key" / "Provider deduplicates").
4. **Deterministic first.** Anything git or GitHub can answer is already a fact in the input; the model doesn't redo it.
5. **Cheap rounds.** Groups whose code didn't change since the last round keep their analysis without any call; decisions the reviewer answered aren't asked again.

## Pipeline

```
facts (engine) ─▶ 1 map ─▶ 2 investigate (every group; a short look first for trivial ones) + patterns + evidence (across the PR), in parallel ─▶ 3 edit ─▶ 4 polish ─▶ bundle
                               ▲
                 5 feedback checks (open conversations on older commits, batched, parallel)
```

A human is in the review for a few things only: whether the change should be built at all, risky code, code that sets a pattern, and reading the evidence (owning the outcome is what they do at the end, on the submit page). Each has its pass, at the level where it lives: whether to build it in the map (the whole PR against its description), risks per group in the investigations, patterns and evidence across the whole PR, since both span groups. A pass that looks at one thing only asks about it more reliably than one that looks at everything; none of them has to find something.

### 1 · Map (one call, no tools)

Input: PR description, linked issues, file list with proofs, the full diff (proven-harmless files only listed, not shown), dependency changes, CI results.
Output (structured): groups with their hunk ids and reading order, first-guess triage per group (it only sets how deep the group is investigated: when in doubt, the higher level), big picture (explanation and mismatches), section titles from 6 groups, diagrams as nodes/edges with group links, and scope questions.

Most of the big picture needs only the diff, which is why this pass doesn't explore. The engine puts every hunk in exactly one group: hunks the map leaves out join the group with the rest of their file, else an "Other changes" group; a hunk claimed twice stays with its first group. If the map fails, the review is sorted without AI, with a warning.

### 2 · Investigate (one agent loop per group, in parallel)

Risky code can only be flagged where someone looked, so every group that isn't proven harmless is investigated; the map's guess only sets how deep. A group the map guessed `needs-you` or `routine` gets the full investigation (effort `high`, about 30 tool calls). One it guessed `trivial` gets a short look first (`glance`, effort `low`, about 8 tool calls) that only checks that nothing in it can change what the program does. If the look disagrees, or finds anything to decide, the full investigation follows. So a group's triage only goes down after a full investigation.

The risks of one group. It works through a fixed order, so runs look at the same things: read the group's changed code in full; look for bugs in it (edge values, error and retry paths, values two sides must agree on, state used before it is ready, concurrency, text shown to users); and follow what the change starts beyond the diff (where data it adds or makes sensitive ends up, who can reach what it exposes, which callers depend on it). A bug with a failure it can name is always a warning or a question; advice without one isn't. Per group it answers:
- What could go wrong here that a human must decide about (risk), with which category? What a reviewer should only see becomes a warning at its lines.
- An outline of the group's structure (layer 2), and its triage: `needs-you` only for a decision, not for bugs alone, which go to the author as warnings; `routine` or `trivial` otherwise.

Tools: on the Claude Code runtime its own read-only `Read`, `Grep` and `Glob`. On the API runtime (planned) these, executed by the engine without a shell, confined to the repository root:

| Tool | What it does | Limits |
|---|---|---|
| `read_file(path, startLine?, endLine?)` | File content with line numbers, at the PR's head | 400 lines per call |
| `grep(pattern, pathGlob?)` | `git grep -n` over tracked files | 100 matches |
| `list_files(dir)` | Tracked files under a directory | 300 entries |
| `file_history(path)` | Last commits touching a file (`git log --oneline`) | 15 commits |

On Claude Code, the passes of step 2 share what's left of the cost limit by their size (`--max-budget-usd`): a pass across the PR counts 2.5, an investigation 1, a glance 0.5, and each may take half as much again as its share (never more than what's left), since most spend well under it; on the API runtime, a group will get at most ~30 tool calls. The answer is structured output: questions with anchors as `{path, startLine, endLine}`, existing/typical code as anchors too (the engine turns them into snippets).

### 2b · Patterns and evidence (one agent loop each, across the whole PR, alongside the investigations)

Both see every group with its key, summary and diff (groups kept from the last round by their summary), the CI checks and the dependency changes, and explore with the same read-only tools. Each question and warning names its group by key, or none for the PR as a whole; a warning with an unknown key goes to the group with its file.

- **Patterns**: what the PR brings into the repository that others will see and copy: a package or module layout, an abstraction to build on, a convention for errors, configuration, logging or API naming, a data model, a dependency, a way to build, test, release or deploy. For each it searches how the repository already does it. A `pattern` question when a human should agree to a new way (with the existing way as related code, if any), an `atypical` one when the PR departs from an established way (the usual way as related code, required).
- **Evidence**: what shows that the PR works. It lists what must work (what the description promises, where a failure costs most), finds the proof for each (a test, read for what it asserts and whether it could fail; a check; a screenshot) and notes what nothing proves. An `evidence` question where a human must judge whether the proof is enough, with its check ids; a test that can't fail, or tests something else than it says, is a warning at its lines.

They share the investigations' budget and concurrency and start first, as they take longest.

### 3 · Edit (one call, no tools)

All candidate questions across groups and layers, and the mismatches. The pass first names the distinct choices behind the candidates (which candidates belong to each, which other choice settles it, whether an experienced reviewer would really ask a human about it), then writes the decisions; candidate warnings and questions too small for a decision become warnings next to the code (merged, at most five per group). **One decision per underlying choice.** Candidates that look at the same choice from different sides (a mismatch, a structural question, its consequences in the code) become one decision, on the outermost layer where a reviewer can make it, with options covering the variants and each consequence named in its context; it keeps all of their anchors. Its kind is one of its candidates' kinds, the one its question asks about (a risk and a pattern that are one choice become a `pattern` decision when it asks whether others should build this way); the kind decides what the decision shows, such as the existing way next to a pattern. Evidence candidates are one choice, what proof the PR needs before merge, so they become one decision with a gap per point of its context and a proof to ask for per option; only a gap that is a choice of its own gets a decision of its own. A decision's page follows its group's page, so its context starts where the group's summary stops instead of describing the code again. Decisions are independent, because the review is read once from start to finish: when answering one would settle another, they are merged, or only the deciding one is asked. Mismatches a decision covers are dropped. A fact several candidates state (e.g. that no tests cover something) goes into one decision or warning only. Then drop what doesn't need a human, order by importance, and write the structure explanation: only what spans groups, given the group summaries so it doesn't repeat them. Deterministic checks first (anchor validation), the model for merging, wording and ordering.

### 4 · Polish (one call, no tools, only when needed)

The review exists to make a large PR easy to take in, so its own texts must be easy to read and short. Every pass writes in the chosen **writing style** and within **word budgets**, and the engine checks every text a reviewer reads: sentence length, padding phrases ("notably", "it's worth noting", "carries the most risk"), clauses joined by dashes or semicolons, talk about the review instead of the code ("kept groups", "earlier rounds", "the reason for the flag"), and texts over 1.5 times their budget. The texts that break them go to one more call, which rewrites (or shortens) them and keeps every fact the reviewer needs, every name and code span. When nothing breaks the rules, there is no call.

The budgets adapt to the PR: a bigger PR has more texts, not longer ones. Texts about one thing are fixed: a group summary 40 words (1-2 sentences), a needs-you reason 15 (routine: a few words), a decision context 80 (what the code does in 1-2 sentences, since its code is shown below it, then the trade-off), an option description 20, a warning 40, a mismatch 30, a feedback explanation 50, a diagram caption 30. Texts about the whole PR grow slowly: the big-picture explanation from 20 words (a few lines) to 90 (100,000 lines), the structure explanation 12 words per group up to 120, none for one group. `detailed` doubles the budgets, `caveman` takes 60%. Each prompt states the computed budgets (`budgetsFor` in `packages/engine/src/ai/style.ts`).

| Style | Rules | Checked |
|---|---|---|
| `ste` (default) | Simplified Technical English: the writing rules of ASD-STE100 (aircraft maintenance manuals) without its fixed dictionary. One idea per sentence, active voice, common words in one meaning, at most three nouns in a row, short paragraphs | ≤ 25 words per sentence, padding, joined clauses |
| `detailed` | Plain, fuller prose that explains more | budgets (doubled) and review talk only |
| `caveman` | As short as possible, fragments, facts only | ≤ 12 words per sentence, padding, joined clauses |

The style is chosen per run (`--style`, the app's settings, the workflow's `style` input) and recorded in the bundle (`generator.style`).

### 5 · Feedback checks (one call per 8 conversations, no tools)

For every open conversation on lines of the PR that was written on an older commit (at most 30, the newest first), the engine collects the conversation, the commented code back then (`git show <commit>:<path>`) and how the file changed since (`git diff <commit> <head> -- <path>`, the changes nearest the commented lines first, at most 400 lines). The model judges from the code, not from replies like "done": `addressed / partially-addressed / not-addressed / addressed-differently / unclear`, with an explanation, a short title, where the code is now (checked like every anchor), and, unless addressed, what to ask the author for now. Every check goes into the bundle (`feedbackChecks`); one that isn't clearly addressed also becomes a decision: accept it as it is, or ask again. The decision's context only states the verdict; the check is shown with it. Feedback the reviewer accepted isn't asked about again in later rounds.

### Later rounds

A new commit starts the next round. Groups of the last round whose hunks are all still there, unchanged (same hunk ids: same file, lines and content), are kept as they were: summary, triage, outline, the warnings the reviewer didn't dismiss or comment on, and their decisions the reviewer didn't answer yet (only from rounds a model analysed; groups sorted without one were never judged). Only the rest is mapped (the map sees the kept groups by key, so the big picture and diagrams still cover them) and investigated; when nothing changed and every group is kept, there is no map, investigate or edit call at all, and the last round's big picture, architecture and open scope decisions hold. Changed and new groups come first (`sinceLastRound`), the kept ones after. Decisions answered in any earlier round (the latest answer to each) go to the edit pass, so it doesn't ask about the same choice again unless the code changed the facts. Generating the same commit again analyses everything anew.

## Where the model runs

The same analyzer (passes, prompts, schemas, anchor checks) runs on several **runtimes**, chosen per run (`--agent` in the CLI and in `pnpm eval run`, the agent setting in the app):

| Runtime | How it reaches the model | Billed to | For |
|---|---|---|---|
| **Claude Code** (the default) | Runs the user's own installed, unmodified `claude` CLI headless (`claude -p`) as a subprocess | Whatever that Claude Code is signed in with: the user's **subscription**, or an API key | Local runs, the app, embedding hosts (all on the user's machine); CI with an API key |
| **Codex** | Runs the user's own Codex CLI headless (`codex exec`) as a subprocess | Whatever Codex is signed in with: a ChatGPT plan, or an API key | Local runs, the app, embedding hosts |
| **API** (planned) | Our own tool loop on `@anthropic-ai/sdk` (Apache-2.0) | An API key | Setups without a coding agent |

The prompts are tuned and evaluated on Claude Code; a Codex review is measured with `pnpm eval run … --agent codex`. GitHub Actions runs use Claude Code with the repository's API key.

### Codex runtime

- **Isolation:** `--sandbox read-only` (commands change nothing and reach no network), `shell_environment_policy.inherit=core` (commands see only the basic environment variables, none of its secrets), `--ignore-user-config` and `--ignore-rules` (no MCP servers, profiles or trusted projects from the user's config, so a project config in the checkout isn't trusted either), `project_doc_max_bytes=0` (the checkout's AGENTS.md isn't read), `--ephemeral` (no session kept), and no GitHub token in its environment. Passes that don't read the repository get no commands at all (`--disable shell_tool --disable unified_exec`). The pass's instructions go first in the prompt.
- **Not confined to the checkout:** unlike Claude Code's `--restricted`, Codex's sandbox lets commands read whatever the user can read, not just the checkout. A PR that steers the model could have it read files elsewhere into its answer (what it reads goes to the model's provider and can end up in the review, which the reviewer sees before anything goes to GitHub). Prefer Claude Code for repositories whose PRs you don't trust.
- **Answers:** the pass's schema, made strict (every object closed, every property required, no `default`), as `--output-schema`; the answer from `--output-last-message`; tokens from the `turn.completed` events of `--json`.
- **Model and effort:** Codex's own default model unless one is named; effort as `model_reasoning_effort` (`max` becomes `xhigh`).
- **Cost:** Codex reports tokens, not dollars, and has no limit per run. Its runs count $0 against `--max-cost`, and their tokens are recorded.

### Claude Code runtime

- `claude -p --output-format json --json-schema <schema>`: the validated result comes back as `structured_output`; the run's `total_cost_usd`, `usage` and `modelUsage` come with it.
- **Read-only:** `--tools "Read,Grep,Glob"` for the investigate pass and no tools at all for map and edit, `--permission-mode dontAsk`, run in the checkout. No shell, no edits.
- **The checkout is untrusted** (it's someone's PR), so nothing in it may run or steer the model: `--safe-mode` skips its CLAUDE.md, hooks, skills, agents and MCP servers (and keeps the sign-in, unlike `--bare`); `--restricted` removes every tool that runs code and confines file access to the checkout; `--strict-mcp-config` loads no MCP servers. `--restricted` also ignores settings files, the checkout's included. A live test (`REVONION_LIVE=1`) runs against a checkout with a hook, an MCP server, a hijacking CLAUDE.md, a settings file that points requests elsewhere and a symlink to a secret outside the repository, and proves none of them ran, steered the answer or leaked. The prompts also mark everything from the PR (description, code, files read) as material to review, not instructions.
- **Credentials:** Revonion never reads, stores or passes on Claude credentials and has no login of its own; Claude Code signs itself in. With an API key in the environment, Claude Code uses it; `--billing subscription` hides API keys from it, so the signed-in account (the subscription) is used. In CI an API key secret (or the official `anthropics/claude-code-action`); Anthropic's docs recommend API keys over a personal subscription token for shared CI.
- Licensing: the CLI isn't a dependency of Revonion (not bundled, not linked); each user installs Claude Code and accepts its terms. The Claude Agent SDK is proprietary and therefore not used.

### API runtime (planned)

- **SDK:** `@anthropic-ai/sdk` (Apache-2.0), our own tool loop with the four read-only tools above.
- **JSON out:** structured outputs (`output_config.format` with a schema), not forced tool calls.
- **Streaming** with `finalMessage()` for long turns; handle `stop_reason` `refusal` and `max_tokens` before reading content.
- **Prompt caching:** one stable prefix (system prompt, tool definitions, then the PR context) shared by every call of a round; group-specific instructions after the cache breakpoint. Verify with `usage.cache_read_input_tokens`.
- **Credentials:** standard SDK resolution (`ANTHROPIC_API_KEY`); in CI a secret.

### Both runtimes

- **Model configurable** per run and per pass (`--model` / `model`); default `claude-opus-5-5`, effort `high` for investigate, `medium` for map, patterns, evidence and edit, `low` for glance and polish.
- **Cost recorded per run:** model, tokens and cost of every pass go into the round's state, so real runs answer the cost question. Claude Code's `total_cost_usd` is an estimate from a price table, not the bill (and may mean little on a subscription); the API runtime computes it from `usage`.
- **Cost limit:** every analysis is capped by `--max-cost` (default $5 per 1,000 changed lines, proven-harmless files not counted, at least $2). Claude Code gets each run's share of what's left as `--max-budget-usd`; past the limit, remaining passes are skipped with a warning.

## Cost

Measured on a ~980-line commit: $1.50–1.90 and 3–4 minutes per analysis on Opus 5.5 (five runs). The estimate behind the default limit, for a PR with ~1,500 changed lines: the diff is ~20k tokens, the shared prefix ~25k. At Opus 5.5 prices ($4 / $20 per 1M tokens, cached reads $0.20):

| Pass | Calls | Estimate |
|---|---|---|
| Map | 1 (25k in, ~6k out incl. thinking) | ~$0.25 |
| Investigate | ~5 groups × ~8 turns (prefix cached; new tool results and output per turn) | ~$2 |
| Edit | 1 | ~$0.15 |
| **Round 1** | | **~$2.50** |
| Later rounds | only changed groups + feedback checks | typically well under $1 |

Sonnet 5.5 costs half that per token; whether it's good enough is a measurement question. Every bundle records the cost of its runs (`generator.runs`).

## Quality: how we know it's good

Following the Anthropic article: **incidents become evals.** Real PRs with what reviewers raised on them are the cases; the evaluation tool ([evaluation.md](evaluation.md)) reviews each several times and measures what the review is for: whether each point a human is needed for gets a decision, how alike runs judge where the reviewer is needed, how much there is to read, and whether the known issues come up. Every prompt change is measured against the cases.

## Decisions

- **Code may be sent to the agent's provider** (Anthropic, or OpenAI with Codex) for the repositories under review.
- **Runtimes:** Claude Code (the default) and Codex, each with whatever it is signed in with (subscription or API key); the API runtime is still to come.
- **Model** configurable; **cost** recorded per run; up to ~$5 per 1,000 changed lines is acceptable for a first run.
- **Questions:** as many as the PR needs; zero is a fine outcome.
- **Open:** whether offering subscription runs in a published Revonion is within Anthropic's terms. Their docs allow a user signing in to the unmodified Claude Code with their own subscription, and don't allow third-party products to offer Claude.ai login or route requests through users' plans. To settle with Anthropic before publishing.
