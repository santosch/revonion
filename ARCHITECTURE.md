# Revonion — Architecture

> Turn a wall of code into a short, ordered list of decisions only a human can make — each with just enough context to make it.

## 1. What problem we solve

Large pull requests, increasingly written by AI agents, are walls of code. Reading them top to bottom is passive, exhausting and ineffective. At the same time, most of the line-by-line reading can (and should) be done by machines.

Revonion combines two ideas:

1. **The review onion** ([trstringer.com/code-review-onion](https://trstringer.com/code-review-onion/)): review from the outside in — **big picture → architecture → details** — and stop at a layer if it fails, instead of polishing code that needs to be rethought.
2. **Humans only where humans are needed** ([Solving code review at Anthropic](https://claude.dev/blog/solving-code-review-at-anthropic/)): a person decides *whether to build it*, reviews *risky code*, judges *architecture that sets a pattern*, *reads the evidence*, and *owns the outcome*. Everything else goes to machines.

Revonion is **not** another AI bug finder. It makes sure a human **understands** the change and **makes the decisions** that are theirs to make.

## 2. The review experience

### Layers × groups

- **Groups** are the unit of navigation. A group is a semantic slice of the change that cuts across files ("Add invoice export" = endpoint + service + migration + its tests). Tests sit with the code they test. Groups are ordered so the story makes sense (usually by dependency: data model → logic → API → UI), not alphabetically.
- **Layers** are zoom levels over the same groups:

| | 1 · Big picture | 2 · Architecture | 3 · Details |
|---|---|---|---|
| You see | PR screenshots, generated flow/sequence/component diagrams — **each group is a node** | The *shape* of each group: new types, signatures, module boundaries, dependency changes; bodies collapsed | Full diffs, with **warnings** at their lines: risks, small bugs and what the checks won't catch |
| Questions about | Should we build it? Is the scope right? | Patterns that will be copied, atypical structure | Risky code, evidence, atypical details |

Within each layer: **explain the layer → ask that layer's questions → move on.** A failed layer can be marked *stopped*, which ends the review with feedback.

Warnings need no decision and don't keep a group from being done. The reviewer dismisses a warning, or writes a comment from the one it suggests; that comment is a normal line comment and goes out with the review.

The UI makes this a **path of pages**, one job per page and **one decision per page**, fully keyboard-driven: the big picture with its decisions, the structure with its decisions, then group by group its page, its decisions, its code page (for groups that need you) and the decisions about its code, the proven-harmless groups, and at the end the summary. Stop is always one click away. Design rules and components: [docs/design.md](./docs/design.md).

### Triage per group

Three levels of attention: decide (red), know what goes on (yellow), nothing to do (gray).

| Level | Meaning | Who decided |
|---|---|---|
| 🔴 `needs-you` | A human must decide something about it: it has decisions attached | AI, after a full investigation |
| 🟡 `routine` | Changes what the program does, nothing to decide. One page with its structure, code one click away | AI, after a full investigation, labelled as such |
| 🟡 `trivial` | Can't change what the program does: texts, translations, comments, docs, renames with every use updated, type-only changes. Walked like routine, in a quieter yellow | AI, after a short look that escalates to a full investigation when in doubt |
| ⚪ `verified-harmless` | Mechanically proven harmless: pure rename, formatting only, lockfile only, generated code, … | A deterministic check, never the LLM alone |

The map's triage is only a first guess that sets how deep each group is looked at; every group that isn't proven harmless is investigated.

Every group must be visited, even if just with one click on *skimmed*. Nothing disappears silently; files the engine could not analyse are listed explicitly with a reason.

### Question kinds

| Kind | Origin | Example |
|---|---|---|
| `scope` | "Should we build it?" | "The PR also changes the export format. Was that intended?" |
| `risk` | Risky code | "`charge()` is retried 5× without an idempotency key. Is it idempotent on the provider side?" |
| `pattern` | Architecture that will be copied | "This introduces a second way of doing DB access. Keep it or use the existing repository layer?" |
| `atypical` | Differs from how this repo usually does it | "Every other route validates with zod; this one hand-parses. Intended?" |
| `evidence` | Reading the evidence | "The tests mock `PaymentClient` entirely. Is that enough evidence for this change?" |
| `feedback` | Was earlier feedback addressed? (round ≥ 2) | "Your comment asked for X; the agent did Y instead. Accept?" |

Rules for questions:
- **As many as the PR needs.** Ordered by importance; questions about the same choice are merged and what needs no human is dropped; zero is fine. Noise is the enemy.
- **Concrete options**, not "Is this fine? [yes]". Free-text comment is always possible.
- **Neutral framing.** Present the facts and both sides; don't lead towards "looks fine".
- **Anchored.** Every claim points to file and line (and embeds the code) so it can be checked in one click.

### Answers go somewhere

- **Only what asks for something is sent.** Each option says whether it means "fine" (no comment at all) or "change" (becomes a comment). A comment of the reviewer's own is always kept.
- **A decision's comment stands on its own**, since the author never saw the decision: the question, the chosen answer with what it means (and the options it combines, for "both"), the facts it was decided on (folded away), then the reviewer's words. Option labels are written to make sense on their own.
- Every comment is pinned to the code its question points at: file, lines, the quoted code and a link to the lines at the reviewed commit.
- **Comments on any code**, as on GitHub: every line in every code view can be commented on, one line or a range, on the old or the new side, with ```` ```suggestion ```` blocks. They're kept in the answers (`lineComments`).
- **The review lives on GitHub as it's written** (see "GitHub" below): each comment goes into the reviewer's pending review at once, and the review is submitted from the app. Without GitHub (a review opened from a file), the review can be copied as one Markdown comment.
- Colleague's PR → GitHub review comments.
- Own agent's PR → also GitHub comments (the agent reads them), plus `answers.json` for direct feedback.
- Pattern decisions ("keep this pattern" / "never do this") → candidates for `CLAUDE.md` / `REVIEW.md`, so the same question doesn't come back (planned).

## 3. Assumptions

- **Always GitHub.** Every review is for a GitHub PR (if in doubt, a draft PR). Title, description, screenshots, linked issues, commits and CI checks come from GitHub (existing review threads too, which the feedback checks read).
- **The analysis needs the code on disk, nothing else does.** The engine scans the whole repository (needed to know what "typical" looks like), at exactly the PR's head commit. Where that checkout comes from depends on where the analysis runs (see "Where the analysis runs"). Reviewing, syncing viewed files and submitting only need the bundle and a GitHub token, so no local checkout is ever required for them.
- **The viewer never needs the repo.** Bundles are self-contained.

## 4. Package layout

```
                    ┌────────────────────────┐
  repo + PR ──────▶ │  @revonion/engine  │  needs checkout + AI + GitHub
                    └───────────┬────────────┘
                                ▼
                    ┌────────────────────────┐
                    │  review bundle (JSON)  │  ◀── @revonion/schema (versioned contract)
                    └───────────┬────────────┘
           ┌────────────────────┼──────────────────────┐
           ▼                    ▼                      ▼
     CLI --json          static HTML file        @revonion/ui (React)
   (CI, agents, jq)    (CI artifact, 1 click)          │
                                              ┌────────┴─────────┐
                                              ▼                  ▼
                                   @revonion/app      weltmaschine plugin
                                   (standalone)            (and other hosts)
```

| Package | Responsibility | Needs repo? |
|---|---|---|
| `@revonion/schema` | zod schemas + TS types for bundle and answers; JSON Schema export | no |
| `@revonion/engine` | git diff, grouping, deterministic checks, AI analysis, caching, rounds → bundle | **yes** |
| `@revonion/service` | What every front end needs around the engine: reviews and answers per PR in revonion's storage, viewed files and the review on GitHub, generating a PR's review (on this machine or in GitHub Actions), the local server for the app | its own: a cache of clones, a checkout per run |
| `revonion` (cli) | the app, `generate`, `serve`, `start`, `html`. JSON on stdout for integrations | `generate` in a checkout |
| `@revonion/ui` | React components: `bundle + answerStore → review experience` | no |
| `@revonion/viewer` | Prebuilt single-file HTML viewer + `renderReviewHtml(bundle)` to inject a bundle | no |
| `@revonion/app` | Standalone app in the browser. On `revonion serve`: lists the PRs and reviews, generates reviews, keeps answers on this machine, and syncs viewed files and the review with GitHub; elsewhere it opens a bundle file | no |
| `@revonion/eval` | Development only: reviews a PR several times and compares the runs (`pnpm eval`) | its own cache |

### Design rules

1. **The bundle is self-contained.** It contains the code itself — hunks, layer-2 outlines, comparison snippets for "typical" code, diagram sources, screenshot URLs. Never only file paths.
2. **Engine output and human answers are separate.** The bundle is read-only. Answers live in a separate `answers.json` that references question IDs (plus the reviewer's comments on lines of code). The UI receives an **answer store** from its host (browser storage for static HTML, app backend, weltmaschine plugin store, …).
3. **The static HTML viewer is prebuilt.** The CLI only injects the bundle JSON into a prebuilt single-file viewer (`@revonion/viewer`, ~2.2 MB, works offline and from `file://`) — CI needs Node, not a bundler. Note: it contains source code; treat it like the repository (CI artifact behind repo permissions, no public hosting of private code).
4. **Front ends share one service** (`@revonion/service`). The CLI, the standalone app and the weltmaschine plugin use the same functions for generating, answers, viewed sync and submitting; the CLI's JSON output stays for scripts and CI.

### UI package must embed cleanly

- React 19 as a **peer dependency**.
- Tailwind **v4**, shipped as **precompiled, prefixed CSS without global preflight**. Never style `html`, `body` or `*`.
- Light and dark theme. The default follows the OS (`prefers-color-scheme`); hosts can force one with the `theme` prop.
- Theme via CSS variables (`--rv-*` on `.rv-root`) so hosts can map their own tokens.
- Its own scroll container (hosts may set `body { overflow: hidden }`).
- Ships compiled JS + `.d.ts` + `style.css`; consumers don't compile our source. Inside this monorepo, packages also export a `source` condition, so the app and tests use the sources directly (no build step, HMR across packages).

Usage in a host:

```tsx
import { Revonion, localStorageAnswerStore, answersStorageKey } from "@revonion/ui";
import "@revonion/ui/style.css";

<Revonion bundle={bundle} answerStore={localStorageAnswerStore(answersStorageKey(bundle))} />
```

### Diagrams

Layer-1 diagrams are **structured data** in the bundle (flow diagrams: nodes and edges; sequence diagrams: participants and messages), each node optionally linked to a group, and each marked new/changed/untouched. The UI draws them itself (SVG, layout by `@dagrejs/dagre`, MIT). Diagram libraries like Mermaid don't fit: Mermaid ships `elkjs` (EPL-2.0 without the GPL secondary-license notice, so not AGPL-compatible), adds several MB to the single-file HTML, and makes linking nodes to groups awkward.

### Screenshots

Screenshots come from the PR description. Images in private repos only load for viewers signed in to GitHub; the UI then shows a link instead. The engine may later embed them into the bundle (data URLs) so static HTML works everywhere.

## 5. Review rounds, caching and feedback checks

> Status: rounds are numbered by commit and saved; unchanged groups are kept and feedback is checked (docs/ai-analyzer.md). Planned: carrying answers into the next round's answers file, the convergence hint.

A review is a **session of rounds** tied to commits:

```
PR #123
 ├─ round 1 @ a1b2c3   bundle + answers + posted comments
 ├─ round 2 @ d4e5f6   bundle + diff since round 1 + feedback checks
 └─ round 3 @ …
```

- **Unchanged groups are kept.** A group whose hunks are all still there, unchanged, keeps its explanation, triage, warnings and open decisions without new AI calls. Only changed or new groups are analysed, and they come first. With nothing changed, there are no AI calls but the feedback checks.
- **Feedback checks.** For every open review thread written on an older commit (yours *and* colleagues', read from GitHub), the next round shows the comment, the code it was about, what changed there since, and a verdict — `addressed`, `partially-addressed`, `not-addressed`, `addressed-differently`, `unclear` — with evidence. The human accepts or rejects. `addressed-differently` is the important one.
- **Answers carry forward.** Decisions answered in earlier rounds aren't asked again: on unchanged code they're dropped, and the analysis of changed code is told what was decided. (Planned: showing the previous answer when a decision returns.)
- **New, unrequested code** added since the last round surfaces as new groups.
- **Convergence** (planned). Round counter visible; after round 3 the UI suggests rethinking the approach (cf. Anthropic's three-round cap).

### State in the UI

The review's state (the model, the answers, GitHub's state, the actions) is a zustand store that `ReviewProvider` keeps current; components take their part of it with a selector (`useReview((s) => s.answers.summary)`) and render only when that part changes. Actions keep their identity for the review's life. Each code view has a store of its own for what shows besides its code (the lines being commented on, the open usages, the comment being written), so its lines are memoized components that each take their own part: choosing lines renders the lines whose colour changes, saving a comment renders that line's comments. Text fields hold their text while it is typed and hand it to the review after a short pause, when left and when they go away (`useDraftText`), so a keystroke renders the field alone.

### State

- Revonion's own storage, outside any repository: `REVONION_HOME`, else `~/.local/share/revonion/` (`XDG_DATA_HOME`; Application Support on macOS, `%APPDATA%` on Windows); `reviews/` holds each PR's rounds. `--state-dir` points elsewhere.
- Contents: the bundle of each round and the reviewer's answers next to it (`round-N.json`, `round-N.answers.json`); answers that can't be read are kept aside, never overwritten. Planned: the analysis cache.
- GitHub review threads are the shared truth across people and machines.

## 6. Integrations

### Front ends on one service

> Status: the service keeps reviews and answers, syncs viewed files, lists the user's PRs and generates reviews on this machine or in GitHub Actions (untested on a real repository), syncs the review with GitHub, behind `revonion serve` and the app.

The CLI, the standalone app and hosts that embed Revonion are front ends to the same `@revonion/service`, so generation, answers, viewed sync and submitting behave the same everywhere. The GitHub token stays on the server side (the local server, or the weltmaschine backend), never in the browser.

### The local server

`revonion serve` serves the app and a small JSON API on `127.0.0.1` (port 4420 by default): the reviews, a review's rounds, its answers, its viewed files and its review on GitHub, the profile, and whether a newer Revonion is out (`GET /api/updates`, `?fresh` to ask now: a checkout of the repository, found next to the running code, compares its commit at the start with GitHub's main using the reviewer's token, the npm package compares its version with npm's latest; the answer holds for six hours, a failed check ten minutes). It runs on [localapp](https://github.com/santosch/localapp) (`@santosch/localapp`), which puts its gate in front of the server. Only the person who started it can use the API, since it acts with their GitHub token:
- requests must be addressed to this server by name (no DNS rebinding);
- every request needs the launch key, new for every launch, as the cookie `localapp-revonion-<port>`: a window gets it through a one-time link, which turns it into an `HttpOnly`, `SameSite=Strict` cookie that other sites' requests never carry; other programs read it from the server's record, which only this user can read;
- changes must come from the app's own pages (no other `Origin`) and also need an `x-revonion` header that a cross-site request can't send unasked.

Several front ends can work on one review at once (the app in two windows, a program that embeds Revonion). The answers carry a revision: the server takes a save only on top of the revision it has stored and counts it up, and refuses an older one with 409 and the stored answers. The UI then merges both sides against the answers it last knew (by question, group, comment, warning and GitHub record: what only one side changed wins, what one side removed stays removed) and saves again; it also re-reads the answers when it is looked at again and every minute while it's visible. `POST /api/generations` with `newRound: true` starts a run only when the newest round doesn't cover the PR's head as GitHub has it right then, else 409, before anything is spent; the app's "New round" uses it.

Answers that can't be saved (the server is gone, or restarted and the window lost its access) are never lost quietly: the top bar says "Not saved" and why, the answers are kept in the browser's storage meanwhile, and saving is tried again every 10 seconds and when the browser is back online. Opening the review again takes the kept answers over, merged with what was stored meanwhile, and saves them.

Nothing a request does can stop the server; errors that aren't the client's are logged to the terminal. Without a GitHub token, reviews still open, and the app shows that viewed files aren't synced, and why.

**Launching** is localapp's; Revonion gives it its name, port, icon, its storage folder (where the record, the log and the start lock live) and when it is busy. Plain `revonion` is how people start the app. It reuses the running server or starts `serve --background` detached (output in `server.log` in Revonion's storage), then opens the app as a Chromium app window (Chrome, Edge, Chromium or Brave; on WSL the Windows browser, which reaches the server through WSL's localhost forwarding; `LOCALAPP_BROWSER` names one to try first), else the default browser. Links to other sites open in the default browser, not in a tab of the app window's browser: the app hands them to the server with `openLinksInBrowser()` from `@santosch/localapp/browser`, and localapp opens them (`http` and `https` only). The window's link carries a one-time code that expires after a minute, so the key isn't on a browser's command line or in its history; only one launch at a time starts a server (a lock file), and every launch takes the server that answers.

The running server is recorded in `server.json` in Revonion's storage: `{"pid", "port", "key"}`, readable only by the user. A record counts only while its server answers as Revonion. **Programs that embed Revonion** run `revonion start`: it starts the server the same way, under the same lock but without a window, and prints `{"port":…,"pid":…}` once the server answers (exit code 1 and a message if it can't). They read the key from `server.json` and send it with every request as the cookie `localapp-revonion-<port>=<key>`, plus `x-revonion: 1` on changes.

A background server takes a free port when 4420 is taken, and stops after 30 minutes in which no app asked it anything (an open app pings it every minute; time asleep doesn't count) and no generation ran; generations still running stop with it. A second server (e.g. `serve --port` in a terminal) runs alongside without taking over the record. `revonion status` says whether one runs and where. `revonion install` adds a menu entry that runs `revonion` with the PATH of the shell it was installed from, since a menu starts programs with a bare PATH that lacks `claude`, `gh` or a version manager's node: a desktop entry on Linux, an app in `~/Applications` on macOS, and on WSL a Windows Start menu shortcut that runs `revonion open --wait` without a window, which waits while the server runs, since WSL stops a distribution's processes once nothing Windows started in it runs.

### Where the analysis runs

Every front end that uses the service can choose:

- **On this machine:** the service keeps one slim clone per repository in its cache (`--filter=blob:none`), checks out exactly the PR's head commit in a temporary worktree per run and deletes it once the bundle is written. Git gets the token from a credential helper that answers for `https://github.com` only, and checkouts don't run git-lfs (a PR's `.lfsconfig` could point it elsewhere). A run asked for the AI analysis fails when it can't start (e.g. Claude Code isn't on the PATH) instead of saving a review without it. The user's own working copies are never touched, and the commit can't be wrong. Billed to the local Claude Code's sign-in (subscription) or an API key.
- **In GitHub Actions:** the service starts a `workflow_dispatch` workflow (`packages/service/workflows/revonion.yml`, to copy into the repository) with the PR, model, cost limit, writing style and a request id; it checks out the PR, runs `generate` with an API key secret, and uploads the bundle as an artifact. The service finds the run by its request id, follows it, downloads the artifact, checks that it is the PR's review, and numbers it as the next round of the reviews on this machine. Nothing runs on the user's machine; the workflow runs from the default branch, and the PR's code is only read, never executed.

The CLI's `generate` runs inside an existing checkout as well (for CI and scripts).

### Reviews and answers

The service keeps rounds and answers per PR in its own storage (not in a repository), so the next round carries answers forward and other tools (weltmaschine) can read the state ("round 2 · 3 open decisions").

### GitHub

Octokit, token resolved from `GITHUB_TOKEN` (CI) or `gh auth token` (local).

- **Viewed files, both ways, on the fly:** GitHub is the source of truth for files. The app reads `viewerViewedState` when a review opens, when it's looked at again and every minute while it's visible, so files ticked on GitHub or in weltmaschine count their groups as seen. Files whose groups are all done here get ticked there (GraphQL `markFileAsViewed`, many per request): reconciled after every change, so answers that load late or a sync that failed earlier catch up. Revonion never unticks a file. When the PR's head has moved past the commit the review covered, it ticks only the files whose content is still the same (blob ids at both commits, GraphQL `object(expression:)`), and the app names the files that changed since. Files GitHub refuses are reported, and the app shows that it isn't in sync, and why. GitHub is the source of truth for "viewed"; weltmaschine reads it from there, so its progress follows without a direct connection.
- **The review, both ways, as it's written** (GraphQL): GitHub is the source of truth for the review, as for viewed files.
  - *Sending.* Every comment (on lines, a warning turned into one, a decision's) goes into the reviewer's pending review at once (`addPullRequestReview` at the reviewed commit, then `addPullRequestReviewThread`); only they see it until it's submitted. GitHub puts new comments on the PR's newest commit, so a comment goes on its lines when those are the same there (the same commit, or the file's content unchanged on the new side), otherwise on its file with the code quoted and linked; one GitHub has no place for in the PR's files goes into the review's own text. Changing or deleting it in the app changes it there.
  - *Records.* The answers keep what went where (`answers.github`: comment and thread ids, and what the reviewer said when it was sent), so each change is one step: send, edit or delete one comment, after typing pauses. A comment changes on GitHub only when the reviewer changes what they said, never because Revonion words it differently.
  - *Reading.* The app reads the PR's review threads when the review opens, when it's looked at again and every minute. Comments of the review edited or deleted on GitHub change here too; pending comments the reviewer wrote on GitHub on lines of the reviewed code join the review; comments already on GitHub for a point of the review (the reviewer's own, at the same place, with the same first line) are linked instead of sent again. Other conversations show at their lines when their lines are the same in the reviewed code (else folded into a card on the page of the group with their file, and on the Submit page), with replies (part of the pending review) and resolving.
  - *Submitting.* The Submit page submits the pending review (`submitPullRequestReview`) with the review's own text (the reviewer's words, where they stopped, comments without a place) as Comment, Approve or Request changes (the last two not on one's own PR). The submitted review shows at once on the Submit page and in the PR's conversation, before GitHub's reads have it; so do comments on the PR and edits (`model/own-writes.ts`). Its text can be changed there afterwards (`updatePullRequestReview`; the host's `editReview`).

### CI

The `revonion.yml` workflow, copied into the repository, makes a review in GitHub Actions when the app starts it (`workflow_dispatch`, with the PR and the settings), never on every push: AI generation costs money. It installs revonion from npm, runs `revonion generate`, and uploads the review as an artifact, which the app downloads. The only secret it needs is `ANTHROPIC_API_KEY`.

### Hosts that embed the review

A host (weltmaschine is one) renders the review with `revonion/ui` and passes stores for the answers, viewed files and the GitHub review. For reviews, generating and answers it uses a local server it starts with `revonion start`, which prints the port; the key is in the server's record, which only the user can read. Several front ends can work on one review: answers are saved on top of a revision and merged when another front end saved meanwhile. Nothing in Revonion is specific to one host.

## 7. Engine

`generate()` runs in this order:

1. Find the repository root and `owner/repo` from the `origin` remote; the PR from `--pr` or the open PR of the current branch.
2. Read the PR from GitHub (behind the `GitHubSource` interface: Octokit in production, a fake in tests).
3. Refuse unless local `HEAD` is the PR's head commit, since the agents read the checkout; warn about uncommitted changes.
4. Diff from the merge base to the head, like GitHub. Exact paths come from `git diff -z --name-status`, counts and binary files from `--numstat -z`, hunks from the patch; the three must agree file by file.
5. Prove what is harmless, conservatively:
   - `rename-only`: moved with 100% similarity.
   - `formatting-only`: `git diff -b` sees nothing (only the *amount* of whitespace changed), or every hunk only reformats (`isFormattingOnly` in the schema package: blank lines, indentation, and the line breaks a formatter moves, inside brackets, after commas and operators, before chained calls, with a trailing comma before a closing bracket). Never in whitespace-sensitive files (Python, YAML, Makefiles, Markdown, …), never across a line with a comment or a multi-line string. `-w` would be wrong: `"a b"` → `"ab"` is a real change. The same check folds formatting-only hunks in files with real changes, and the analysis gets them without their code.
   - `lockfile-only`, `docs-only` (doc formats, not whole `docs/` folders), `generated-only` (unambiguous markers like `__generated__/`, `.min.js`, protobuf output, or a `linguist-generated` attribute in the `.gitattributes`, the one GitHub folds generated files by; read with `git check-attr --source` at the base branch's tip, never at the PR's head, so a PR can't call its own code generated; `linguist-generated=false` overrides the path markers).
   - Moved code isn't a proof but is found the same way, from the diff alone (`movedBlocks` in the schema package): removed lines that come back elsewhere, indentation aside, in stretches of at least three lines with enough distinctive text (lines removed more than twice, like closing tags, don't count), up to three changed lines between stretches. The UI folds them where they leave and shows only what changed where they arrive.
6. Dependency changes from every touched `package.json` (license from `node_modules` when installed); CI checks and commit statuses as evidence; screenshots from the PR description; where the functions, classes and exported constants the PR adds are used (`findUsages`: declarations on added lines of code, unless a removed line declared the name; one `git grep -w` at the head for all names, the declaration's own line aside).
   - **Code facts** (`collectCodeFacts` in `engine/src/code-facts`), only when the checkout is at the PR's head, files with uncommitted changes aside: a language server reads the checkout once, for the names on the lines the diff shows, and the bundle keeps what it says (`codeFacts`): each name's hover (signature and documentation), its declaration (in the repository only; a declaration in a file the PR doesn't change brings that file's content along, within a size limit), the types it infers (inlay hints), and exact references for the usages, which replace the name search's count where the server knows every file the search found. One plugin per language (`LanguagePlugin`: which files, how its server starts, its settings, what readies a checkout); TypeScript and JavaScript use tsrs (`tsrs --lsp --stdio`, Rust, fast and light on memory), shipped as a dependency. The safety limits of the analysis hold: nothing is installed, nothing of the repository runs (tsrs runs external code only with `--runExternalCode`, which it never gets, so `tsconfig` plugins stay off), and for a checkout without `node_modules` the plugin only links the workspace's own packages (`package.json` workspaces, `pnpm-workspace.yaml`) into a `node_modules` it removes afterwards. Types from outside packages then stay unknown; a hover or inlay with `any` in its type is left out, since that is mostly a type the server couldn't tell. The links are listed in a file in that `node_modules`, and only those are removed (a run that was stopped leaves them for the next one to remove); a stopped generation (the app's Stop, Ctrl-C) ends the server and removes them too. A checkout with a symbolic link that leads out of the repository gets no code facts at all: the server would follow it, and other files of the machine, or a device that never ends, would reach the bundle. Everything here is best-effort: a language without a plugin, a server that is missing, fails or runs past its time budget (2 minutes) leaves its part out with a warning, and the review is whole without it.
7. The **analyzer** turns these facts into groups, explanations and questions. The `basicAnalyzer` (no AI) only sorts: proven-harmless files by proof, the rest by area (first two directories, tests next to their code), all marked `needs-you` because nothing was judged.
8. Validate the bundle against the schema (an invalid bundle is a bug) and save it as the next round.

## 8. AI

- Claude is the default provider. Model calls go through a thin internal interface; additional providers only when needed.
- Deterministic first: diffs, renames, formatting-only detection, lockfile/generated detection, dependency changes and CI status are computed without an LLM. The LLM explains, groups, finds questions and judges — it never alone marks something `verified-harmless`.
- **Design and status:** [docs/ai-analyzer.md](./docs/ai-analyzer.md).
- **Evaluation:** `@revonion/eval` reviews a PR several times at one commit and compares the runs: which issues come back every time, and which findings reviewers raised they find ([docs/evaluation.md](./docs/evaluation.md)).
- **Runtimes:** the user's own installed Claude Code run headless (`claude -p`), or Codex (`codex exec`), billed to whatever each is signed in with (a subscription or an API key). Planned: an API runtime on `@anthropic-ai/sdk` (Apache-2.0) for setups without either. The Claude Agent SDK is proprietary and not used.

## 9. Licensing

- Revonion is licensed under **AGPL-3.0-only**. Anyone may use, change and share it. Whoever builds it into a product or runs it as a service for others must publish that product's source under the AGPL too. This keeps Revonion out of closed products; it does not forbid commercial use as such.
- No contributor agreement for now. Note: as long as all code is ours, we can grant exceptions or commercial licenses; outside contributions without a CLA would end that.
- Shipped dependencies must be AGPL-compatible. We keep them permissive (MIT, Apache-2.0, BSD-2/3-Clause, ISC, 0BSD, …).
- Build/test tooling that never ships may additionally be MPL-2.0 (e.g. `lightningcss`, used unmodified by Vite and Tailwind).
- `pnpm check:licenses` enforces both allowlists and runs in CI. Exceptions need a written reason in `scripts/check-licenses.ts`.

## 10. Tech stack

TypeScript 5.9 (strict), pnpm workspaces, Node ≥ 22.18, zod v4, Vitest, React 19, zustand, Vite, Tailwind v4.

- **Lint/format:** oxlint (type-aware via tsgolint) and oxfmt, with the rule set taken over from weltmaschine (claubsidian) so both projects read the same.
- **Why not TypeScript 7 yet:** the React lint plugins (`@eslint-react/*`, `@typescript-eslint/*`) use TypeScript's JS API, which TS 7 no longer provides. Revisit when they support it.
- Repo scripts are TypeScript run directly by Node (type stripping), type-checked by the root `tsconfig.json`.
