# onion-review

**Review large, AI-written pull requests without drowning in them.**

Large PRs feel like a wall of code. onion-review turns them into a short, ordered list of decisions that only a human can make, each with just enough context to make it.

- **Outside in, like an onion:** big picture → architecture → details. Each layer is explained first, then you answer that layer's questions, then you move on.
- **Grouped, not alphabetical:** changes are grouped into meaningful slices across files. Harmless groups are marked so you can skim them quickly.
- **Only what needs a human:** onion-review points you at risky code, patterns that others will copy, atypical code and the evidence, and asks you what you think.
- **Rounds:** regenerate after changes, reuse what didn't change, and check whether feedback was actually addressed.

> Status: the review UI, a standalone viewer app, a single-file HTML viewer and the engine + CLI work. Without AI analysis yet: real PRs are sorted and checked deterministically, but not explained and no questions are asked. The AI analyzer is next. See [ARCHITECTURE.md](./ARCHITECTURE.md).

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

The bundle is saved under `.onion-review/` in the repository (it ignores itself in git). `--json` prints it on stdout for other tools.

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
