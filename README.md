# Revonion

**Review large, AI-written pull requests without drowning in them.**

Large PRs feel like a wall of code. Revonion turns them into a short, ordered list of decisions that only a human can make, each with just enough context to make it.

- **Outside in, like an onion:** the big picture first (should this exist, does it do what it says), then the PR group by group: each group's structure, the decisions about it, its code.
- **Grouped, not alphabetical:** changes are grouped into meaningful slices across files, in an order that tells the story. Routine groups show their structure only; proven-harmless ones come last, to skim.
- **Only what needs a human:** whether it should be built at all, risky code, patterns others will copy, and whether the evidence shows it works. Everything else is the machine's job.
- **Rounds:** a push starts the next round. Groups whose code didn't change keep their analysis, decisions you made aren't asked again, and earlier comments are checked against the new code.

## How a review is made

```mermaid
flowchart TB
  pr(["<b>Pull request</b><br/>description · diff · CI checks"])
  engine["<b>Engine</b> · no AI<br/>reads diff and checks,<br/>proves what's harmless"]
  map["<b>① Map</b> · the whole PR<br/>groups, which need you,<br/>big picture, mismatches<br/><i>Should this be built at all?</i>"]

  subgraph agents["② Agents in parallel"]
    investigate["<b>Investigate</b><br/>each group that needs you<br/><i>What could go wrong?</i>"]
    patterns["<b>Patterns</b><br/>the whole PR<br/><i>What will others copy?</i>"]
    evidence["<b>Evidence</b><br/>the whole PR<br/><i>What proves it works?</i>"]
    feedback["<b>Feedback</b><br/>from round 2<br/><i>Old comments addressed?</i>"]
  end

  edit["<b>③ Edit</b><br/>one decision per choice,<br/>warnings at the code"]
  polish["<b>④ Polish</b><br/>short, plain texts"]
  you(["<b>You</b><br/>big picture → group by group → submit"])
  github[("<b>GitHub</b><br/>your pending review")]

  pr --> engine --> map
  map --> investigate & patterns & evidence & feedback
  investigate & patterns & evidence & feedback --> edit
  edit --> polish --> you
  engine -. proven harmless .-> you
  you <-. comments as you write .-> github

  classDef fact fill:#e2e8f0,stroke:#64748b,color:#0f172a
  classDef outer fill:#dbeafe,stroke:#2563eb,color:#0f172a
  classDef middle fill:#ccfbf1,stroke:#0d9488,color:#0f172a
  classDef inner fill:#dcfce7,stroke:#16a34a,color:#0f172a
  classDef person fill:#ffffff,stroke:#0f172a,stroke-width:2px,color:#0f172a
  class pr,engine,github fact
  class map outer
  class investigate,patterns,evidence,feedback middle
  class edit,polish inner
  class you person
  style agents fill:transparent,stroke:#0d9488,stroke-dasharray:4 3,color:#0d9488
```

Each agent looks at one thing a human is needed for, at the level where it lives: risks per group, patterns and evidence across the whole PR. One that looks at one thing asks about it more reliably than one that looks at everything, and none of them has to find something. The agents only read the checkout; nothing in the repository runs or steers them. The edit pass then turns everything they raised into one decision per underlying choice, so you answer each choice once; what needs no decision becomes a warning next to its code, written as the comment the author would get. Details: [docs/ai-analyzer.md](./docs/ai-analyzer.md).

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

The app is a window of Chrome, Edge, Chromium or Brave (on WSL, the Windows one), or a tab of your default browser if none of them is installed. `revonion serve` runs the same server in a terminal instead and prints its link. Other programs that use Revonion run `revonion start`: it starts the server without a window if none runs and prints `{"port":…,"pid":…}`; the key for its API is in `server.json` in Revonion's storage, readable only by you.

The app lists the PRs that ask for your review and your own open PRs, each with its review if there is one, and what GitHub knows: files and lines changed, CI checks, merge conflicts, the reviewers and where each stands, when your review was requested. You can search them and filter by author or drafts. **Generate** reviews a PR on this machine (Revonion keeps a slim clone per repository in its storage and checks out the PR's commit for the run only; your own working copies aren't touched) or in GitHub Actions (see [Generating in GitHub Actions](#generating-in-github-actions)). Pasting a PR's link reviews any other PR. When a PR has commits its review doesn't cover, **New round** reviews it again. A running generation can be cancelled; in GitHub Actions, that cancels the workflow run too.

The app keeps your answers next to the review. Marking a group reviewed or skimmed ticks its files as viewed on GitHub (a file shared by several groups once all of them are done), and files you tick on GitHub count their groups as seen here, so your progress is the same everywhere. Revonion never unticks a file. Once the PR has newer commits than the review, it ticks only the files that are still the same as in the review; the others hold changes nobody has seen, and the app names them.

Your review goes to GitHub as you write it: every comment (on lines, from a warning, or a decision's) lands in your pending review at once, which only you see until you submit it from the Submit page as Comment, Approve or Request changes. Edits and deletions go both ways, so you can also write or change comments on github.com. Others' conversations on the PR show at their lines, where you can reply and resolve them.

With `--ai`, the review is explained and asks what needs a human. It runs your installed Claude Code, billed to what it's signed in with: your subscription, or an API key (`--billing subscription` ignores API keys). Claude Code only gets to read the checkout; nothing in the repository (its CLAUDE.md, hooks, MCP servers) runs or steers it. Each run reports its estimated cost; `--max-cost` limits it (default: $5 per 1,000 changed lines, at least $2). `--style` sets how the texts are written: `ste` (Simplified Technical English, the default), `detailed` or `caveman`; in the app it's in the settings. Details: [docs/ai-analyzer.md](./docs/ai-analyzer.md); how alike runs are, and whether they find what reviewers found: [docs/evaluation.md](./docs/evaluation.md).

### Generating in GitHub Actions

The analysis then runs on GitHub, billed to an API key there, and the app takes the review from the run's artifact. For a repository:

1. Copy [`packages/service/workflows/revonion.yml`](./packages/service/workflows/revonion.yml) to `.github/workflows/revonion.yml` on its default branch.
2. Add the secrets `ANTHROPIC_API_KEY` (pays for the analysis) and `REVONION_SOURCE_TOKEN` (read access to this repository, from which the run builds Revonion until it's on npm).
3. Your GitHub token has to be allowed to start the repository's workflows and read their artifacts (the `repo` scope that `gh auth login` asks for is enough).

## Packages

| Package | Status |
|---|---|
| [`@revonion/schema`](./packages/schema) | review bundle + answers contract |
| [`@revonion/engine`](./packages/engine) | reads the PR and the checkout, proves what's harmless, assembles the bundle |
| [`revonion`](./packages/cli) | the CLI: `generate`, `html` |
| [`@revonion/ui`](./packages/ui) | React review UI: layers, groups, questions, summary |
| [`@revonion/viewer`](./packages/viewer) | the review as one self-contained HTML file (for CI artifacts, or to send around) |
| [`@revonion/app`](./packages/app) | standalone viewer: open a bundle (or the demo), answers kept in the browser |

## Development

```sh
pnpm install
pnpm build
pnpm check   # typecheck, lint, format, tests, license check
```

## License

[AGPL-3.0](./LICENSE): free to use, change and share. If you build Revonion into a product or run it as a service for others, that product's source must be published under the AGPL too.
