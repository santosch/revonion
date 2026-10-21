# Design: Calm focus

onion-review is about one thing: helping a person really engage with a change that's too big to read. The UI follows from that. It is calm, it shows one thing at a time, and it makes progress feel good without pressure.

The philosophy combines **Calm Technology** (technology that informs without demanding attention) with **editorial typography** (hierarchy from type and space, not from decoration).

## Principles

1. **One thing at a time.** Every page has one job: explain a layer, review a group, make a decision, check out of a layer. The next step is always obvious (one primary button, `→`). Decisions come as a deck, one card at a time.
2. **Space, not boxes.** Hierarchy comes from size, weight and spacing; groups are separated by spacing first, then a hairline. A surface (border plus fill) only for a drop target or a dialog. A decision is not a card: it is page content, its question set off by a hairline. Code isn't a card either: it runs to the edges of the content column as a band, its file named in a slim header between hairlines, with line numbers aligned to the page's text. Never a box in a box.
3. **Quiet colour.** Warm paper neutrals, one calm accent (lagoon blue), and semantic colours that are muted and only carry meaning. "Needs you" is terracotta, not alarm red: it asks for attention, it doesn't raise one.
4. **Progress you can feel.** Small, honest indicators: answered decisions get a check, layers get a check in their tab, the deck shows how many decisions are left. No percentages competing for attention, no red counters.
5. **Keyboard first.** Everything works without the mouse: `→`/`←` (or `j`/`k`) move, `1`–`9` choose, `c` comments, `r`/`s` mark a group, `d` switches the diff view, `?` lists it all. Visible key hints (`<Kbd>`) teach the shortcuts in passing.
6. **Room for code.** Text keeps a readable measure (~70 characters), code takes the full width of the page. Code lines never wrap: code columns are as wide as the longest line, and a block scrolls sideways only when the screen is too narrow. Side by side is used where both halves fit; a block whose lines are too long for that shows unified (with a note) rather than hiding a half off-screen, and new or deleted files always show in one column.

## Layout

- One bar on top (48 px): the PR, the layer tabs, progress, diff view, help, host actions.
- On wide screens, the pages of the current layer on the left (256 px). It's the map: where you are, what's seen and decided. Each group shows its triage as a coloured dot with its size (files, +/−) under the title, so the layer reads at a glance. The current group opens up to list its decisions, so you can see and jump between them.
- The page in the middle, scrolling on its own.
- One bar at the bottom (56 px): back, the page's action (e.g. "Reviewed, next"), next.
- Sticky chrome stays below 20% of the height at 1280×800 (here: 104 px, 13%). Designs must work from 1280×800 up.

## Navigation

A review is a path of pages: for each layer an overview, then its groups (layer 2: those with structure or decisions; layer 3: all of them) and decisions, then a checkpoint where you continue or stop (the onion's gate); at the end the summary. `model/path.ts` builds the path; back/next, the left map and the tabs all work on it. The position is remembered per PR and round.

## Tokens

All colours are CSS variables on `.or-root` (`--orv-*`), each defined once with `light-dark()`, so light and dark can't drift apart. `data-theme="system"` follows the OS. Hosts can override any token.

| Token | Use |
|---|---|
| `canvas`, `surface`, `sunken` | page, objects (cards, code), recessed (inline code, controls) |
| `line`, `line-strong` | hairlines; borders of controls |
| `fg`, `muted`, `subtle` | text: main, secondary, hints |
| `accent` | the one interactive colour: primary buttons, links, focus, current place |
| `harmless`, `routine`, `needs` | the three triage levels; also `add`/`del` in diffs |
| `mark` | lines a decision points at |

## Components

Built bottom-up, so new screens reuse instead of reinvent:

- `primitives/`: Button, Kbd, Tag/Dot, SegmentedControl, Markdown, Page, typography, Dialog. They know nothing about reviews.
- `code/`: CodeBlock, DiffView (split, unified, plain), FileDiff, SnippetBlock.
- `diagrams/`: flow and sequence diagrams, drawn in SVG; geometry is pure and separate.
- `review/`: the review's building blocks: DecisionCard and DecisionDeck, group header/outline/code, tags, evidence, visuals.
- `pages/`: one component per kind of page.
- `shell/`: top bar, layer tabs, the left map, the footer, shortcuts, layout, skeleton.

Loading shows a skeleton of the real layout (`ReviewSkeleton`), never "Loading…" text.
