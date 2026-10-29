# onion-review

**Review large, AI-written pull requests without drowning in them.**

Large PRs feel like a wall of code. onion-review turns them into a short, ordered list of decisions that only a human can make, each with just enough context to make it.

- **Outside in, like an onion:** big picture → architecture → details. Each layer is explained first, then you answer that layer's questions, then you move on.
- **Grouped, not alphabetical:** changes are grouped into meaningful slices across files. Harmless groups are marked so you can skim them quickly.
- **Only what needs a human:** onion-review points you at risky code, patterns that others will copy, atypical code and the evidence, and asks you what you think.
- **Rounds:** regenerating after a push starts the next round. Reusing what didn't change and checking whether earlier feedback was addressed are planned.

> Status: the review UI, a standalone viewer app, a single-file HTML viewer and the engine + CLI work. Real PRs are sorted and checked deterministically; with `--ai` they're also explained and the questions that need a human are asked, through your own Claude Code. See [ARCHITECTURE.md](./ARCHITECTURE.md).

## Try it

```sh
pnpm install
pnpm --filter @onion-review/app dev
# open http://127.0.0.1:4410/?demo
```

Or as a single HTML file:

```sh
pnpm build && pnpm --filter @onion-review/viewer demo
# open packages/viewer/dist/demo.html
```

## Review a PR

Inside the checked-out repository, on the PR's branch (GitHub CLI signed in, or `GITHUB_TOKEN` set):

```sh
pnpm onion-review generate --html review.html   # from this repo, until it's published to npm
```

The review is saved in onion-review's own storage, outside the repository: `~/.local/share/onion-review/` (Application Support on macOS, `%APPDATA%` on Windows, or `ONION_REVIEW_HOME`). `--json` prints it on stdout for other tools.

To review, open the app on your machine:

```sh
pnpm onion-review serve   # then open the link it prints
```

It lists your reviews and keeps the answers next to them. Marking a group reviewed or skimmed ticks its files as viewed on GitHub (a file shared by several groups once all of them are done), and files you tick on GitHub count their groups as seen here, so your progress is the same everywhere. onion-review never unticks a file, and it doesn't tick anything once the PR has newer commits than the review: those changes are still unseen.

With `--ai`, the review is explained and asks what needs a human. It runs your installed Claude Code, billed to what it's signed in with: your subscription, or an API key (`--billing subscription` ignores API keys). Claude Code only gets to read the checkout; nothing in the repository (its CLAUDE.md, hooks, MCP servers) runs or steers it. Each run reports its estimated cost; `--max-cost` limits it (default: $5 per 1,000 changed lines, at least $2). Details: [docs/ai-analyzer.md](./docs/ai-analyzer.md).

## Packages

| Package | Status |
|---|---|
| [`@onion-review/schema`](./packages/schema) | review bundle + answers contract |
| [`@onion-review/engine`](./packages/engine) | reads the PR and the checkout, proves what's harmless, assembles the bundle |
| [`onion-review`](./packages/cli) | the CLI: `generate`, `html` |
| [`@onion-review/ui`](./packages/ui) | React review UI: layers, groups, questions, summary |
| [`@onion-review/viewer`](./packages/viewer) | the review as one self-contained HTML file (for CI artifacts, or to send around) |
| [`@onion-review/app`](./packages/app) | standalone viewer: open a bundle (or the demo), answers kept in the browser |

## Development

```sh
pnpm install
pnpm build
pnpm check   # typecheck, lint, format, tests, license check
```

## License

[AGPL-3.0](./LICENSE): free to use, change and share. If you build onion-review into a product or run it as a service for others, that product's source must be published under the AGPL too.
