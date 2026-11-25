# Design: Calm focus

Revonion is about one thing: helping a person really engage with a change that's too big to read. The UI follows from that. It is calm, it shows one thing at a time, and it makes progress feel good without pressure.

The philosophy combines **Calm Technology** (technology that informs without demanding attention) with **editorial typography** (hierarchy from type and space, not from decoration).

## Principles

1. **One thing at a time.** Every page has one job: explain a layer, show a group, make one decision, check out of a layer. The next step is always obvious (one primary button, `→`).
2. **Space, not boxes.** Hierarchy comes from size, weight and spacing; groups are separated by spacing first, then a hairline. A surface (border plus fill) only for a drop target or a dialog. A decision is page content, its question set off by a hairline. Code runs across the content area as a band, its file named in a slim header between hairlines; where the area is wide, the band is a box with a small margin to both edges. What would crowd a page folds into a card: one row that sums it up, a click slides the list open inside the card, under a hairline, its rows edge to edge. Never a box in a box.
3. **Clear, awake colour.** Crisp neutral grays and saturated colours that keep you engaged without alarming you. Colour always means something: blue is "you are here / do this", green is approval only (answered, reviewed, done), rose-red asks for you, yellow is routine, gray is harmless. They are three levels of attention: decide, know what goes on, nothing to do. Trivial is the quiet end of yellow, the routine yellow mixed with the harmless gray. Semantic colours have a deeper text variant so they stay readable.
4. **Progress you can feel.** Small, honest indicators: answered decisions get a green check, seen groups get a check or an eye in the map, and the map shows each group's size. No percentages competing for attention, no red counters.
5. **Motion that orients.** Pages slide in from the direction you're moving while the last one slides out, both at once (~240 ms), so there's never an empty moment between them; the map's selection glides to its new place, every hover and selection change transitions. Nothing bounces; reduced-motion settings turn it off. States (selected, active, hover) differ in colour, background and markers only, never in font weight: a weight change shifts the text's width and can't transition.
6. **Keyboard first.** Everything works without the mouse: `→`/`←` (or `j`/`k`) move, `1`–`9` choose, `c` comments, `r`/`s` mark a group, `d` switches the diff view, `?` lists it all. Visible key hints (`<Kbd>`) teach the shortcuts in passing.
7. **Room for code.** Pages are a text column at a readable measure in the middle of the content area, its text left-aligned; only code and diagrams run across the full width of the content area, with more room above and below them than between paragraphs, and on wide screens a small margin to its edges, so they sit in the middle too. A label that names code (a group on the proven-harmless page, "The code now") belongs to the code: it starts where the code's file names start. Code lines never wrap. The chosen view is kept: side by side stays side by side, and a code column whose lines are longer than it is wide scrolls sideways, both halves together, while the line numbers stay in place; the scrollbars stick to the bottom of the screen while the code is in view. Only one-sided changes (new or deleted files) show in one column. Every diagram and image opens full screen (the icon next to a diagram's title, a click on an image), fitted to the window: drag or scroll to move, Ctrl+scroll or pinch to zoom, `+` `−` `0` and the arrows from the keyboard, "Fit" to see all of it again.
8. **Code reads as one piece per file.** A tall tinted header with the file name set off from its folder (sticky while its code scrolls past), directly on the code, so a new file stands out from the lines before it; one hairline between files and nothing else. All hunks of a file share one grid, so columns line up across the file. Hidden unchanged lines are one quiet row, its caret in the line-number column: "13 more unchanged lines", clickable as a whole (a short gap opens fully, a long one by 20 lines next to the changes). An icon in the header opens the complete file with its changes in a full-size dialog.
9. **Every page starts the same way.** A breadcrumb bar above the page says where it sits (layer, group, "Decision 1 of 2"), muted and clickable. Below it, the page's title, large, with its labels (triage, kind) on the same line at the right; then what follows the title.
10. **Comment on any line, as on GitHub.** Hovering a line shows a "+" beside its number; press it to comment on the line, drag it to cover more lines, or Shift+click another line to extend. The picked lines turn blue, and the comment is written right under the last of them, in that side's code column. On the new side, "Suggest a change" inserts a suggestion block with the picked lines, ready to edit; a saved suggestion shows as the lines out and the lines in. Comments show in every view of their lines (the group's code, a decision's excerpt, the whole file) and in the summary.

## Layout

- One bar on top (56 px): the logo, the PR, progress, help, host actions (in the app: the settings), and the diff view's switch where the host doesn't keep it in its settings. The logo's three rings are the onion's layers: the outer ring the big picture, the middle ring the structure and the groups' pages, the eye the details. Only the layer you're on has its colour, the others are gray; on the submit page all three are coloured.
- On wide screens, the whole review on the left (320 px; drag its border between 240 and 560 px, arrow keys on the border too, double-click resets; the width is remembered), on a slightly darker band; the current page's row is lighter. It's the map: where you are, what's seen and decided. Top-level rows (big picture, structure, each group, proven harmless, submit) run edge to edge with hairlines between them. The row you're in opens its pages, up to three levels: a group, its decisions and its code page, and under the code page the decisions about its code. Small headings between the groups give orientation like the day headings in a mail list: "Groups", or the sections of a PR with six groups or more, and "Finish" above proven harmless and submit. Each group shows its triage as a coloured left border and its size under the title, in columns that line up from row to row; the review's own pages weigh like groups, with a larger icon and a line on what waits there (decisions and mismatches, groups and how many need you, the harmless files' size with the gray border, how many decisions are made).
- The page in the middle, scrolling on its own, under a breadcrumb bar (40 px): section, group, code page, page.
- One bar at the bottom (56 px): back, stop, then "Reviewed, next" (or "Skimmed, next") on a group's pages, and next. Marking a group as seen is always that button; moving on alone marks nothing. Stop asks what has to change first and goes to the submit page, with "Request changes" chosen.
- Messages in the bottom right corner, above the bottom bar: what failed and what to do about it (errors stay until closed), or that something finished (those go by themselves). One cause says it once: a restarted or stopped Revonion is one message, however many requests fail because of it. The quiet icons in the top bar keep saying what isn't in step while it lasts.
- The app's settings are one window over the page, its sections in a list on the left: Profile (the GitHub account and where its token comes from), Generation, Appearance, Diff view (split or unified, and what comes for diffs), Keyboard. Each icon at the top of the dashboard opens it at its section; the gear in a review opens it at the diff view.
- Sticky chrome stays below 20% of the height at 1280×800 (here: 152 px, 19%). Designs must work from 1280×800 up.

## Navigation

A review is one line of pages, walked group by group: the big picture (the PR's own description, where the code differs from it, what people and bots said on the PR with their reviews' verdicts, diagrams, CI) and its decisions; the structure (what spans groups, dependencies, the groups in order) and its decisions, left out for a PR with one group; then each group in story order: its page (what it changes, its files with their structure, folded), its decisions, and for groups that need you a code page (all files open, with the warnings; tests, translations, generated files, lockfiles and formatting-only changes stay folded, moved code is one row where it left and one where it arrives, with only what changed on the way, and a new declaration carries a chip at the code's right edge with how often it is used, which lists the places under its line) and the decisions about its code. Routine and trivial groups have only their page: the same files and structure, the code one click away; decisions about their code follow it. A file opened in a list folds away again with a click on its name. The proven-harmless groups share one page at the end, then the submit page: what is still open folded into a card with a warning sign (a click lists it), the form to submit, your review on GitHub and the other reviews, one tile each, newest first, then those asked who haven't reviewed (the verdict's icon in its colour next to the avatar, when and how many commits ago, the review's own text, a long one cut short and sliding open; asked again when they were). Conversations on GitHub that no code on show carries fold into a card under a group's files (opened, each conversation has its file as its header, its comments set apart by hairlines) and into a card on the submit page. Where commits came in after the commit reviewed here, "Re-check the new commits" makes the next round, says how it goes, and opens it on its big picture when it's done. `model/path.ts` builds the path and the map's lines; back/next, the map and the breadcrumbs all work on it. The position is remembered per PR and round.

## Tokens

All colours are CSS variables on `.rv-root` (`--rv-*`), each defined once with `light-dark()`, so light and dark can't drift apart. `data-theme="system"` follows the OS. Hosts can override any token.

| Token | Use |
|---|---|
| `canvas`, `sidebar`, `surface`, `sunken` | page, the map's band, lighter objects (selection, code), recessed (inline code, controls) |
| `line`, `line-strong` | hairlines; borders of controls |
| `fg`, `muted`, `subtle` | text: main, secondary, hints |
| `accent` | blue: primary buttons, links, focus, the current place |
| `approve` | green: answered, reviewed, done; nothing else |
| `needs`, `routine`, `trivial`, `harmless` | triage: rose-red, yellow, yellow mixed with gray, gray; `*-text` variants for writing |
| `add`, `del` | diff lines |
| `accent` bar | lines a decision points at: a bar on their left, over their diff colour |

## Components

Built bottom-up, so new screens reuse instead of reinvent:

- `primitives/`: Button, Kbd, Tag/Dot, SegmentedControl, Markdown, Page, typography, Dialog, ZoomDialog (pan and zoom, math in `zoom.ts`), ZoomableImage. They know nothing about reviews.
- `code/`: CodeBlock, DiffView (split, unified, plain), FileDiff, SnippetBlock.
- `diagrams/`: flow and sequence diagrams, drawn in SVG; geometry is pure and separate.
- `review/`: the review's building blocks: decisions with their options, group header/outline, file lists, tags, evidence, visuals, the PR's conversation.
- `pages/`: one component per kind of page.
- `shell/`: top bar, the layer flow, breadcrumbs, the left map, the footer, shortcuts, layout, skeleton.

Loading shows a skeleton of the real layout (`ReviewSkeleton`), never "Loading…" text.
