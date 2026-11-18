# Revonion

**Review large, AI-written pull requests without drowning in them.**

Large PRs feel like a wall of code. Revonion turns them into a short, ordered list of decisions that only a human can make, each with just enough context to make it.

- **Outside in, like an onion:** the big picture first (should this exist, does it do what it says), then the PR group by group: each group's structure, the decisions about it, its code.
- **Grouped, not alphabetical:** changes are grouped into meaningful slices across files, in an order that tells the story. Routine and trivial groups get one page with their structure, the code a click away; proven-harmless ones come last, to skim.
- **Only what needs a human:** whether it should be built at all, risky code, patterns others will copy, and whether the evidence shows it works. Everything else is the machine's job.
- **Rounds:** a push starts the next round. Groups whose code didn't change keep their analysis, decisions you made aren't asked again, and earlier comments are checked against the new code.

## How a review is made

```mermaid
flowchart TB
  pr(["Pull request"]) --> engine["Engine<br/>no AI"] --> map["Map<br/>Build this at all?"]
  map --> investigate["Investigate<br/>What could go wrong?"]
  map --> patterns["Patterns<br/>What will others copy?"]
  map --> evidence["Evidence<br/>What proves it works?"]
  map --> feedback["Feedback<br/>Comments addressed?"]
  investigate & patterns & evidence & feedback --> edit["Edit<br/>one decision per choice"]
  edit --> polish["Polish<br/>short, plain texts"] --> you(["You"])
  engine -. proven harmless .-> you

  classDef step fill:transparent,stroke:#a1a1aa,stroke-width:1px
  classDef agent fill:transparent,stroke:#a1a1aa,stroke-width:1px,stroke-dasharray:4 3
  classDef person fill:transparent,stroke:#2563eb,stroke-width:2px
  class pr,engine,map,edit,polish step
  class investigate,patterns,evidence,feedback agent
  class you person
```

- **Engine:** reads the diff and the CI checks, and proves what it can without AI: lockfiles, generated code, pure formatting, renames. Those files skip the analysis.
- **Map:** sorts the rest into groups that tell the story, notes where the code and the description don't match, asks whether the PR should be built at all, and guesses how much each group needs you.
- **Agents**, at the same time, each on one thing a human is needed for: an investigation per group for what could go wrong, and across the whole PR the patterns it sets and the evidence that it works. From round 2, earlier comments are checked against the new code. Every group is investigated; the map's guess only sets how deep. A group guessed trivial gets a short look, and the full investigation if the look disagrees. The agents only read the checkout; nothing in the repository runs or steers them.
- **Edit:** turns everything raised into one decision per underlying choice. What needs no decision becomes a warning next to its code, written as the comment the author would get.

Details: [docs/ai-analyzer.md](./docs/ai-analyzer.md).

## What you go through

```mermaid
flowchart LR
  big["Big picture"] --> structure["Structure"] --> groups
  subgraph groups["Groups, in story order"]
    direction TB
    needs["Needs you<br/>page · decisions · code"]
    routine["Routine<br/>one page"]
    trivial["Trivial<br/>one page"]
  end
  groups --> harmless["Proven harmless<br/>skim"] --> submit(["Submit"])

  classDef step fill:transparent,stroke:#a1a1aa,stroke-width:1px
  classDef needs fill:transparent,stroke:#e11d48,stroke-width:2px
  classDef routine fill:transparent,stroke:#eab308,stroke-width:2px
  classDef trivial fill:transparent,stroke:#c5aa59,stroke-width:2px
  classDef person fill:transparent,stroke:#2563eb,stroke-width:2px
  class big,structure,harmless step
  class needs needs
  class routine routine
  class trivial trivial
  class submit person
  style groups fill:transparent,stroke:#a1a1aa,stroke-dasharray:4 3
```

Every group gets one of three levels of attention:
- **Red:** you decide something.
- **Yellow:** you should know what goes on. Trivial is its quiet end: changes that can't alter what the program does, like texts, comments or renames.
- **Gray:** proven harmless by the tooling.

Groups stay in story order whatever their level; only the proven-harmless ones wait at the end. Your comments go to your pending review on GitHub as you write them, and you submit it at the end.

> Status: the review UI, a standalone viewer app, a single-file HTML viewer and the engine + CLI work. Real PRs are sorted and checked deterministically; with `--ai` they're also explained and the questions that need a human are asked, through your own Claude Code. See [ARCHITECTURE.md](./ARCHITECTURE.md).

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
