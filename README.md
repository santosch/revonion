<p align="center"><img src="packages/app/public/revonion.svg" width="88" alt=""></p>

<h1 align="center">Revonion</h1>

<p align="center"><b>A team of AI agents reads the whole pull request.<br>You make the calls that need a human.</b></p>

AI writes code faster than anyone can review it. A 3,000-line pull request lands, and the honest choices are an afternoon of reading or a skim and a hope. Revonion is the third one. A team of AI agents goes through every changed line, each looking for one thing a human has to judge. An editor agent turns what they found into a short review that tells the PR's story in order. You answer the decisions that matter, and your answers land on GitHub as review comments.

On a real 3,600-line pull request, that's **9 decisions and about 8 minutes of reading**.

## How a review is made

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img alt="A pull request goes through the engine, which proves the harmless files, and a map agent that groups the rest. A team of agents works on it in parallel: investigators, a pattern scout, an evidence auditor and a feedback checker. An editor agent turns their findings into the decisions you make." src="docs/images/flow-light.svg">
</picture>

- **The engine (no AI)** reads the diff and the CI checks and proves what's harmless with deterministic checks: lockfiles, generated code, pure formatting. Those files never reach a model.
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
- **Measured, not guessed.** An evaluation harness reviews the same pull requests again and again. It checks that runs agree with each other and that they find what human reviewers found. Every change to the agents is measured before it ships ([docs/evaluation.md](./docs/evaluation.md)).
- **Your agents, your subscription.** The agents run on your own Claude Code or Codex CLI, signed in as it is. No new account, no keys handed over.
- **Built for rounds.** After a push, only what changed is analysed again; your answers stay, and earlier comments are checked against the new code.
- **Embeddable.** The review is a React component with a small API, so other tools can host it.

## Try it

```sh
pnpm install
pnpm --filter @revonion/app dev
# open http://127.0.0.1:4410/?demo
```

Or as a single HTML file:

```sh
pnpm build && pnpm --filter @revonion/viewer demo
# open packages/viewer/dist/demo.html
```

## Review a PR

Inside the checked-out repository, on the PR's branch (GitHub CLI signed in, or `GITHUB_TOKEN` set):

```sh
pnpm revonion generate --html review.html   # from this repo, until it's published to npm
```

The review is saved in Revonion's own storage, outside the repository: `~/.local/share/revonion/` (Application Support on macOS, `%APPDATA%` on Windows, or `REVONION_HOME`). `--json` prints it on stdout for other tools.

To review, open the app on your machine:

```sh
pnpm revonion           # opens the app in its own window, starting it in the background
pnpm revonion install   # once: adds revonion to your app menu (Linux, WSL's Start menu, macOS)
pnpm revonion stop      # stops it (it also stops after 30 minutes without the app)
```

The app is a window of Chrome, Edge, Chromium or Brave (on WSL, the Windows one), or a tab of your default browser if none of them is installed. `revonion serve` runs the same server in a terminal instead and prints its link. Other programs that use Revonion run `revonion start`: it starts the server without a window if none runs and prints `{"port":…,"pid":…}`; the key for its API is in `server.json` in Revonion's storage, readable only by you, and goes with every request as the cookie `localapp-revonion-<port>` (see [ARCHITECTURE.md](./ARCHITECTURE.md#the-local-server)). Starting, windows and the menu entry are [localapp](https://github.com/santosch/localapp)'s; `revonion status` says whether the server runs.

The app lists the PRs that ask for your review and your own open PRs, each with its review if there is one, and what GitHub knows: files and lines changed, CI checks, merge conflicts, the reviewers and where each stands, when your review was requested. You can search them and filter by author or drafts. **Generate** reviews a PR on this machine (Revonion keeps a slim clone per repository in its storage and checks out the PR's commit for the run only; your own working copies aren't touched) or in GitHub Actions (see [Generating in GitHub Actions](#generating-in-github-actions)). Pasting a PR's link reviews any other PR. When a PR has commits its review doesn't cover, **New round** reviews it again. A running generation can be cancelled; in GitHub Actions, that cancels the workflow run too.

The app keeps your answers next to the review. Marking a group reviewed or skimmed ticks its files as viewed on GitHub (a file shared by several groups once all of them are done), and files you tick on GitHub count their groups as seen here, so your progress is the same everywhere. Revonion never unticks a file. Once the PR has newer commits than the review, it ticks only the files that are still the same as in the review; the others hold changes nobody has seen, and the app names them.

Your review goes to GitHub as you write it: every comment (on lines, from a warning, or a decision's) lands in your pending review at once, which only you see until you submit it from the Submit page as Comment, Approve or Request changes. Edits and deletions go both ways, so you can also write or change comments on github.com. Others' conversations on the PR show at their lines, where you can reply and resolve them.

With `--ai`, the review is explained and asks what needs a human. It runs your installed Claude Code, billed to what it's signed in with: your subscription, or an API key (`--billing subscription` ignores API keys). With `--agent codex` (in the app: the agent setting) it runs your Codex CLI instead, on what Codex is signed in with. The agent only gets to read the checkout; nothing in the repository (its CLAUDE.md or AGENTS.md, hooks, MCP servers) runs or steers it. Each run reports its estimated cost; `--max-cost` limits it (default: $5 per 1,000 changed lines, at least $2). `--style` sets how the texts are written: `ste` (Simplified Technical English, the default), `detailed` or `caveman`; in the app it's in the settings. Details: [docs/ai-analyzer.md](./docs/ai-analyzer.md); how alike runs are, and whether they find what reviewers found: [docs/evaluation.md](./docs/evaluation.md).

### Generating in GitHub Actions

The analysis then runs on GitHub, billed to an API key there, and the app takes the review from the run's artifact. For a repository:

1. Copy [`packages/service/workflows/revonion.yml`](./packages/service/workflows/revonion.yml) to `.github/workflows/revonion.yml` on its default branch.
2. Add the secrets `ANTHROPIC_API_KEY` (pays for the analysis) and `REVONION_SOURCE_TOKEN` (read access to this repository, from which the run builds Revonion until it's on npm).
3. Your GitHub token has to be allowed to start the repository's workflows and read their artifacts (the `repo` scope that `gh auth login` asks for is enough).

## Packages

| Package | What it is |
|---|---|
| [`@revonion/schema`](./packages/schema) | the review bundle and answers contract |
| [`@revonion/engine`](./packages/engine) | reads the PR and the checkout, proves what's harmless, runs the AI analysis, assembles the bundle |
| [`@revonion/service`](./packages/service) | generating, answers, viewed files and the GitHub review, for every front end; the local server |
| [`revonion`](./packages/cli) | the CLI: the app, `generate`, `html`, `start` |
| [`@revonion/ui`](./packages/ui) | the React review UI, embeddable in other tools |
| [`@revonion/app`](./packages/app) | the app: your PRs, generating, reviewing |
| [`@revonion/viewer`](./packages/viewer) | the review as one self-contained HTML file (for CI artifacts, or to send around) |
| [`@revonion/eval`](./packages/eval) | how alike runs of the analysis are, and whether they find what reviewers found |

## Development

```sh
pnpm install
pnpm build
pnpm check   # typecheck, lint, format, tests, license check
```

## License

[AGPL-3.0](./LICENSE): free to use, change and share. If you build Revonion into a product or run it as a service for others, that product's source must be published under the AGPL too.
