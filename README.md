<p align="center"><img src="packages/app/public/revonion.svg" width="88" alt=""></p>

<h1 align="center">Revonion</h1>

<p align="center"><b>A team of AI agents reads the whole pull request.<br>You make the calls that need a human.</b></p>

> [!IMPORTANT]
> **Revonion is not an AI reviewer.** It doesn't review the code *for* you. It hands the code *to* you: sorted into a story, explained, and boiled down to the calls only a human can make. You still review it; you just don't go insane doing it.

AI writes code faster than anyone can review it. A pull request with thousands of changed lines lands, and the honest choices are an afternoon of reading or a skim and a hope. Revonion is the third one. A team of AI agents goes through every changed line, each looking for one thing a human has to judge. An editor agent turns what they found into a short review that tells the PR's story in order. You read it, answer the decisions that matter, and your answers land on GitHub as review comments.

## How a review is made

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img alt="A pull request goes through the engine, which proves the harmless files, and a map agent that groups the rest. A team of agents works on it in parallel: investigators, a pattern scout, an evidence auditor and a feedback checker. An editor agent turns their findings into the decisions you make." src="docs/images/flow-light.svg">
</picture>

- **The engine (no AI)** reads the diff and the CI checks and proves what's harmless with deterministic checks: lockfiles, generated code (by its path or the repository's `linguist-generated` attributes), pure formatting (whitespace and the line breaks a formatter moves). Those files never reach a model, nor does the code of a formatting-only hunk in a file with real changes.
- **The map agent** sorts the rest into groups that tell the PR's story, notes where the code and the description disagree, and asks whether the change should exist at all.
- **The agent team works in parallel**, each agent on one question:
  - investigators, one per group: what could go wrong?
  - a pattern scout: what will others copy, and does it fit the repository?
  - an evidence auditor: do the tests and checks prove that it works?
  - a feedback checker: were the earlier comments really fixed?

  They read the whole repository, but they can't change anything, and nothing in the pull request can steer them. Coming back with nothing is a valid result.
- **The editor agent** merges everything into one decision per real choice, each with its code and concrete options. Small things become comments next to the code, ready to send.

## What you go through

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/walk-dark.svg">
  <img alt="First the big picture, then each group in story order, by attention: needs you, routine, trivial. Proven-harmless files come last, then you submit to GitHub." src="docs/images/walk-light.svg">
</picture>

Every group gets one of three levels of attention:

| Level | Meaning |
|---|---|
| Red | you decide something |
| Yellow | you should know what goes on; trivial is its quiet end (texts, renames, comments) |
| Gray | proven harmless by the tooling, to skim |

Groups stay in story order whatever their level; only the proven-harmless ones wait at the end. Your comments go into your pending review on GitHub as you write them, and files you mark as seen are ticked as viewed there, and the other way round.

## Why it's different

- **Humans only where humans are needed.** It follows how [Anthropic reviews its own code](https://claude.dev/blog/solving-code-review-at-anthropic/): machines do the line-by-line reading. People decide whether a change should be built, judge risky code and patterns others will copy, and read the evidence.
- **Grounded, never invented.** Agents point at lines. Revonion checks every pointer against the code and shows the code itself, so a claim about code that isn't there is dropped.
- **Your agents, your subscription.** The agents run on your own Claude Code or Codex CLI, signed in as it is. No new account, no keys handed over.
- **Safe on anyone's pull request.** The agents read a separate checkout of the PR and can't change anything. Nothing in the repository (its CLAUDE.md or AGENTS.md, hooks, MCP servers) runs or steers them.
- **Built for rounds.** After a push, only what changed is analysed again; your answers stay, and earlier comments are checked against the new code.

## Get started

You need:
- **Node.js** 22.18 or newer;
- **GitHub access:** the GitHub CLI signed in (`gh auth login`), or `GITHUB_TOKEN` set;
- **a coding agent, signed in:** [Claude Code](https://claude.com/claude-code) or the [Codex CLI](https://github.com/openai/codex).

```sh
npm install -g revonion
revonion            # opens Revonion
revonion install    # optional: adds Revonion to your app menu
```

Revonion lists the pull requests that wait for your review and your own open ones. For each, it shows what GitHub knows: size, CI checks, conflicts, the reviewers and where each stands. Press **Generate** and the agents get to work on your machine, in a checkout of their own, so your working copies are never touched. Then open the review. For any other PR, paste its link (or owner/repo#number) into the search: it comes up from GitHub, ready to generate.

## Reviewing

- **Your comments live on GitHub.** Every comment, whether on a line, from a warning or as a decision's answer, goes into your pending review at once. You submit it at the end as Comment, Approve or Request changes. Edits go both ways, so you can switch to github.com at any time. Your texts stay editable wherever they show, the submit page and the PR's conversation included (the pen on hover).
- **The whole conversation is in the review.** What people and bots said on the PR (comments, reviews with their verdict, a review bot's summary) is on the big picture page, where you can answer. Comments on code are at their lines, where you can reply and resolve them; those whose lines aren't shown fold into a card on the page of the group with their file.
- **Less to read.** Tests, translations, generated files and lockfiles start folded on a group's code page, and so do changes that only reformat: a hunk that only moves whitespace or line breaks is one row, "Formatting only", that opens with a click. Code the PR moves shows as moved, not as removed and added again: "Moved from …" where it arrives, with only the lines that changed on the way, and "Moved to …" where it left. The name of each function, class and exported constant the PR adds is underlined where it is declared: hover it to see how often it is used across the repository, click it for the places. A wavy underline means it isn't used anywhere.
- **Code as in an editor.** For TypeScript and JavaScript, Revonion asks a language server ([tsrs](https://github.com/oxc-project/tsrs)) about the code while it makes the review, and keeps the answers in it: hover a name for its signature and documentation, Ctrl+click (⌘+click on a Mac) it to open its declaration full screen without leaving the review, and turn on "Show inferred types inline" to see the types the code leaves to inference in grey. The usage counts are then exact references instead of a name search. Nothing of the PR's repository runs and nothing is installed for it, so types from outside packages stay unknown; where the server can't help (another language, a server that fails), the review is the same without it.
- **Your progress is everywhere.** Marking a group reviewed ticks its files as viewed on GitHub, and files ticked on GitHub count as seen in Revonion.
- **Where everyone stands.** The submit page shows your review on GitHub (its text stays editable), then every other reviewer, newest review first: their verdict, when and how many commits ago they gave it, and what they wrote with it. Those asked who haven't reviewed yet come last. What is still open folds into one row.
- **New round.** When the PR gets new commits, **Re-check** on the submit page (or the circling arrows next to **Open** on the dashboard) reviews only what changed, and the review opens on the new round when it's done. Earlier comments are checked against the new code: fixed, partly fixed, or not.
- **Nothing fails silently.** When something doesn't reach GitHub or isn't saved, a message says so and what to do. Answers that can't be saved are kept in your browser until they can be.

## Settings

The cog at the top of the dashboard opens the settings (and the cog in a review the parts that matter there: the profile, the diff view, the keyboard): your GitHub profile (the account of `gh auth login`, or `GITHUB_TOKEN`), how reviews are made, the theme, the diff view (split or unified, and switches for hiding whitespace changes, folding formatting, showing moved code as moved, counting usages and showing inferred types inline), the keyboard shortcuts, and updates. Revonion checks every few hours whether a newer version is out (a checkout of this repository against GitHub, the npm package against npm) and shows an arrow at the top while one is, with the commands that update it.

- **Agent:** Claude Code (the default) or Codex. Each bills what it's signed in with: your subscription or an API key. Claude Code only gets to read the PR's checkout; Codex's sandbox can read your other files too.
- **Where reviews are made:** on your machine, or in GitHub Actions (untested, see below).
- **Writing style:** Simplified Technical English (short sentences, the default), detailed prose, or as short as it gets.
- **Cost:** each review reports its estimated cost and stops at a limit, by default $5 per 1,000 changed lines (at least $2). Codex reports tokens instead, so it has no limit.
- **Old reviews:** once a PR has been merged or closed for 7 days, its review is removed from your machine. `REVONION_KEEP_DAYS` sets the days; `never` keeps everything.

## From the command line

Inside a checkout of the repository, on the PR's branch:

```sh
revonion generate                            # review the PR of the checked-out branch
revonion generate --pr 482 --html review.html
revonion generate --agent codex --style detailed
```

The review is saved in Revonion's storage, outside the repository: `~/.local/share/revonion/` (Application Support on macOS, `%APPDATA%` on Windows, or `REVONION_HOME`), where the app finds it. `--json` prints it for other tools. `revonion html <review.json>` turns a review into a single HTML file that opens anywhere, to send around or keep with CI. `revonion --help` lists everything.

## Generating in GitHub Actions

> **Untested.** Generating in GitHub Actions is built and tested against a faked GitHub, but hasn't run on a real repository yet. Expect rough edges, and tell us what breaks.

The agents then run on GitHub, billed to an API key there, and Revonion picks up the review when it's done. For a repository:

1. Copy [`packages/service/workflows/revonion.yml`](./packages/service/workflows/revonion.yml) to `.github/workflows/revonion.yml` on its default branch.
2. Add the secret `ANTHROPIC_API_KEY`, which pays for the analysis.
3. Your GitHub token has to be allowed to start the repository's workflows and read their artifacts. The `repo` scope that `gh auth login` asks for is enough.

## Embedding Revonion

Other tools can host the review. `npm install revonion` (with React 19) gives them `revonion/ui`, the review as a React component, and `revonion/schema`, its formats and parsers:

```tsx
import { Revonion } from "revonion/ui";
import "revonion/ui/style.css";
import { parseBundle } from "revonion/schema";

<Revonion bundle={review} answerStore={store} shortcuts="within" />
```

The host passes stores for answers, viewed files and the GitHub review; optionally a `location` (where it keeps the page shown, e.g. in its router, so back and forward move between the review's pages), a `home` (where the logo leads), and `diffMode` and `diffOptions` with their `on…Change` and `onOpenSettings` when it keeps the diff's settings itself and has a settings window of its own (without them, the review's cog opens its own settings window). `revonion start` starts the local server without opening anything and prints `{"port":…,"pid":…}`; its API (reviews, generating, answers, the GitHub review) is described in [ARCHITECTURE.md](./ARCHITECTURE.md#the-local-server).

## Development

```sh
pnpm install
pnpm build
pnpm check                         # typecheck, lint, format, tests, licence check
pnpm revonion <command>            # the command line, run from the source
pnpm --filter @revonion/app dev    # the app with a demo review: http://127.0.0.1:4410/?demo
pnpm diagrams                      # redraws the diagrams in this README
pnpm release:pack                  # builds the npm package in release/ (then npm pack there)
```

| Package | What it is |
|---|---|
| [`revonion`](./packages/cli) | the command line and the app |
| [`@revonion/engine`](./packages/engine) | reads the PR and the checkout, proves what's harmless, runs the agents |
| [`@revonion/service`](./packages/service) | generating, answers, viewed files and the GitHub review; the local server |
| [`@revonion/ui`](./packages/ui) | the review as a React component |
| [`@revonion/app`](./packages/app) | the app around it: your PRs, generating, reviewing |
| [`@revonion/viewer`](./packages/viewer) | the review as one self-contained HTML file |
| [`@revonion/schema`](./packages/schema) | the review and answers formats |
| [`@revonion/eval`](./packages/eval) | the evaluation harness (below) |

**Evaluation harness.** Agents never answer the same way twice. `pnpm eval` reviews the same pull requests several times and checks that the runs agree with each other and find what human reviewers found. Changes to the agents are measured with it ([docs/evaluation.md](./docs/evaluation.md)); how the agents work is in [docs/ai-analyzer.md](./docs/ai-analyzer.md).

## License

[AGPL-3.0](./LICENSE): free to use, change and share. If you build Revonion into a product or run it as a service for others, that product's source must be published under the AGPL too.
