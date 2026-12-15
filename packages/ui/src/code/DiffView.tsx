import { Plus } from "lucide-react";
import { isWhitespaceSensitive } from "@revonion/schema";
import {
  Fragment,
  use,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { tokenize, tokenizeDiff, type FileSources, type Token, type Tokens } from "../highlight/highlighter";
import { useOnScreen, useTokens, type HighlightRequest } from "../highlight/useTokens";
import { codeWidth, lineKey, toSplitRows, withoutWhitespaceChanges, type CodeLine } from "../model/diff";
import type { Language } from "../model/language";
import { linePlaces, rangeLines, type LinePlace, type LineSlot, type Side } from "../model/line-comments";
import type { DiffMode } from "../model/preferences";
import { cx } from "../util";
import { ReviewContext } from "../state/context";
import { mapLineRuns, type DiffItem } from "./items";
import { GitHubReplies, GitHubThreadView, OnGitHub } from "./GitHubThread";
import { LineCommentForm, LineCommentView } from "./LineComments";
import { RowBlocks } from "./RowBlock";
import { WarningView } from "./WarningView";
import {
  LINE_NUMBER,
  LINE_SIDE,
  LINE_VIEW,
  targetRange,
  useLineCommenting,
  type LineCommenting,
} from "./useLineCommenting";
import { SCROLL_X, useLinkedScroll } from "./useLinkedScroll";
import { useLineUsages, type LineUsages } from "./line-usages";
import { decorate, nameOnLine, type Decoration, type Insert } from "./marks";
import { UsageList, UsageName } from "./Usages";
import { usageSummary } from "./usage-summary";
import { CodeHover } from "./CodeHover";
import { factFits, useFileFacts, type FileFacts } from "./code-facts";
import { CodeNavContext, isMac } from "./code-nav";
import { Kbd } from "../primitives/Kbd";
import { useTooltips } from "../primitives/useTooltips";

// Code is laid out as one grid: every row shares the same columns, so the two halves of a
// side-by-side diff stay aligned across the whole file (in blocks of rows, see RowBlock.tsx). Lines
// never wrap. Each code column shows what fits and scrolls sideways, all columns together, while
// line numbers stay in place; the scrollbars stick to the bottom of the screen while the code is in
// view. Full-width rows (hidden lines, changes shown elsewhere) sit between the lines. Every line
// can be commented on, as on GitHub: a "+" appears beside the line number on hover, and comments
// show under their last line.

/** "plain" is code that isn't a diff (a snippet): one line number, no signs. */
export type CodeViewMode = DiffMode | "plain";

const BACKGROUND: Record<CodeLine["kind"], string> = {
  add: "rv:bg-add-soft",
  del: "rv:bg-del-soft",
  ctx: "",
};

const SIGN: Record<CodeLine["kind"], string> = { add: "+", del: "−", ctx: "" };

/** The background of a line: lines picked for a comment, or its change (anchored lines keep theirs). */
const lineBackground = (line: CodeLine, picked = false) => (picked ? "rv:bg-accent-soft" : BACKGROUND[line.kind]);

/** Anchored lines are marked by a bar in their first cell, so added and removed lines keep their colour. */
const markerBar = (line: CodeLine) => line.marked && "rv:shadow-[inset_4px_0_0_var(--rv-accent)]";

// Gutters are sized in `ch` like the code.
const NUMBER = 6;
const SIGN_WIDTH = 2;
/** Room after the longest line. */
const CODE_PADDING = 3;

// The first column also holds the code's left padding, so row colours run to the edge.
const FIRST_NUMBER = `calc(${NUMBER}ch + var(--rv-code-inset))`;
const CODE = "minmax(12ch, 1fr)";

/** The columns of a view, and which hold code (in split view: the old side's, then the new side's). */
const LAYOUT: Record<CodeViewMode, { columns: string; code: number[] }> = {
  split: { columns: `${FIRST_NUMBER} ${SIGN_WIDTH}ch ${CODE} ${NUMBER}ch ${SIGN_WIDTH}ch ${CODE}`, code: [3, 6] },
  unified: { columns: `${FIRST_NUMBER} ${NUMBER}ch ${SIGN_WIDTH}ch ${CODE}`, code: [4] },
  plain: { columns: `${FIRST_NUMBER} ${CODE}`, code: [2] },
};

/** Code follows the shared sideways scroll (by the variable where the scroll timeline can't move it). */
const SHIFTED: CSSProperties = { transform: `translateX(calc(var(${SCROLL_X}, 0px) * -1))` };

const numberCell = "rv:pr-[1ch] rv:text-right rv:text-subtle rv:select-none";

function NumberCell({
  line,
  value,
  first = false,
  divider = false,
  picked = false,
  gutter,
}: {
  line: CodeLine;
  value: number | undefined;
  first?: boolean;
  divider?: boolean;
  picked?: boolean;
  /** The comment button, at the cell's right edge. */
  gutter?: ReactNode;
}) {
  return (
    <span
      className={cx(
        numberCell,
        "rv:relative",
        lineBackground(line, picked),
        first && markerBar(line),
        divider && "rv:border-l rv:border-line"
      )}
    >
      {value}
      {gutter}
    </span>
  );
}

function SignCell({ line, picked = false }: { line: CodeLine; picked?: boolean }) {
  return (
    <span
      className={cx(
        "rv:select-none",
        lineBackground(line, picked),
        line.kind === "add" && "rv:text-add",
        line.kind === "del" && "rv:text-del"
      )}
    >
      {SIGN[line.kind]}
    </span>
  );
}

function CodeCell({
  line,
  tokens,
  picked = false,
  decorations = [],
  inserts = [],
  newLine,
}: {
  line: CodeLine;
  tokens: Token[] | undefined;
  picked?: boolean;
  /** Stretches of the line shown as something of their own (names that say what they are). */
  decorations?: Decoration[];
  /** Things between its characters (inferred types). */
  inserts?: Insert[];
  /** The new file's line it is, where a declaration can be shown (only on the new side). */
  newLine?: number | undefined;
}) {
  const pieces: Token[] = tokens ?? [{ content: line.text || " ", offset: 0 }];
  const show = (part: Token[], key: string) =>
    tokens ? (
      <Fragment key={key}>
        {part.map((token, i) => (
          // oxlint-disable-next-line react-x/no-array-index-key -- pieces of a fixed line
          <span key={i} className="rv-tok" style={token.style as CSSProperties}>
            {token.content}
          </span>
        ))}
      </Fragment>
    ) : (
      <Fragment key={key}>{part.map((piece) => piece.content).join("")}</Fragment>
    );
  return (
    <span className={cx("rv:relative rv:overflow-hidden", lineBackground(line, picked))}>
      <code
        data-rv-line={newLine}
        className="rv-diff-shifted rv:block rv:w-max rv:pr-[3ch] rv:whitespace-pre rv:[tab-size:4]"
        style={SHIFTED}
      >
        {decorations.length + inserts.length > 0 ? decorate(pieces, decorations, inserts, show) : show(pieces, "all")}
      </code>
    </span>
  );
}

function EmptyHalf({ divider }: { divider: boolean }) {
  return (
    <>
      <span className={cx("rv:bg-sunken/60", divider && "rv:border-l rv:border-line")} />
      <span className="rv:bg-sunken/60" />
      <span className="rv:bg-sunken/60" />
    </>
  );
}

/** A full-width row: its icon in the line-number column, its text from the next column on. */
function FullRow({ row }: { row: Extract<DiffItem, { kind: "row" }> }) {
  const className = cx(
    "rv:col-span-full rv:grid rv:h-6 rv:grid-cols-subgrid rv:items-center rv:bg-sunken/70 rv:text-left rv:font-sans rv:text-xs rv:text-subtle",
    row.onClick && "rv:cursor-pointer rv:transition-colors rv:hover:bg-accent-soft/60 rv:hover:text-accent"
  );
  const content = (
    <>
      <span className={cx(numberCell, "rv:flex rv:justify-end")}>{row.icon}</span>
      <span className="rv:col-[2/-1] rv:truncate">{row.content}</span>
    </>
  );
  return row.onClick ? (
    <button type="button" onClick={row.onClick} className={className}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  );
}

/** The "+" beside a line number: press to comment on the line, drag to cover more lines. */
function AddComment({
  side,
  no,
  plain,
  first,
  commenting,
}: {
  side: Side;
  no: number;
  plain: boolean;
  /** The view's entry for the keyboard: Tab reaches the first line, arrow keys the others. */
  first: boolean;
  commenting: LineCommenting;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const all = [
      ...(event.currentTarget
        .closest("[data-comment-grid]")
        ?.querySelectorAll<HTMLButtonElement>(`[data-add-comment="${side}"]`) ?? []),
    ];
    all[all.indexOf(event.currentTarget) + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
  };
  return (
    <button
      type="button"
      data-add-comment={side}
      // Arrow keys move between lines here, so the review's shortcuts stay out.
      data-own-keys
      tabIndex={first ? 0 : -1}
      aria-label={`Comment on ${plain ? "" : `${side} `}line ${no}`}
      data-rv-tip="Comment on this line (drag for more lines, Shift+click to extend)"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        commenting.start(side, no, { drag: !event.shiftKey, extend: event.shiftKey });
      }}
      // Pointer presses are handled above; this is the keyboard's way in (Shift extends).
      onClick={(event) => {
        if (event.detail === 0) commenting.start(side, no, { drag: false, extend: event.shiftKey });
      }}
      onKeyDown={onKeyDown}
      className="rv:absolute rv:top-0 rv:right-0 rv:z-[5] rv:flex rv:size-5 rv:translate-x-1/2 rv:cursor-pointer rv:items-center rv:justify-center rv:rounded rv:bg-accent rv:text-on-accent rv:opacity-0 rv:transition-opacity rv:group-hover/line:opacity-100 rv:focus-visible:opacity-100"
    >
      <Plus className="rv:size-3.5" aria-hidden />
    </button>
  );
}

/** A row under a line for its comments: the content sits in the code column of the line's side. */
function CommentRow({ column, warning = false, children }: { column: number; warning?: boolean; children: ReactNode }) {
  return (
    <div className="rv:col-span-full rv:grid rv:grid-cols-subgrid rv:border-y rv:border-line rv:bg-canvas rv:font-sans">
      <div
        className={cx(
          "rv:min-w-0 rv:space-y-3 rv:py-3 rv:pr-[3ch]",
          warning && "rv:border-l-2 rv:border-routine rv:pl-3"
        )}
        style={{ gridColumn: column }}
      >
        {children}
      </div>
    </div>
  );
}

/** Splits items into runs of lines and the rows between them, keeping each line's index. */
function runs(items: DiffItem[]) {
  const result: ({ kind: "lines"; lines: { line: CodeLine; index: number }[] } | Extract<DiffItem, { kind: "row" }>)[] =
    [];
  let index = 0;
  for (const item of items) {
    if (item.kind === "row") {
      result.push(item);
      continue;
    }
    const last = result.at(-1);
    if (last?.kind === "lines") last.lines.push({ line: item.line, index });
    else result.push({ kind: "lines", lines: [{ line: item.line, index }] });
    index++;
  }
  return result;
}

interface RowsProps {
  items: DiffItem[];
  tokens: Tokens;
  mode: CodeViewMode;
  width: number;
  scroll: ReturnType<typeof useLinkedScroll>;
  commenting: LineCommenting | null;
  /** The side of the file plain code comes from. */
  plainSide: Side;
  /** Where the declarations on these lines are used, if the file has any. */
  usages: LineUsages | null;
  /** What a language server knew about the file's names, if anything. */
  facts: FileFacts | null;
  /** Inferred types show inline. */
  inlineTypes: boolean;
}

function Rows({ items, tokens, mode, width, scroll, commenting, plainSide, usages, facts, inlineTypes }: RowsProps) {
  // Declarations whose places are open under their line, by line.
  const [openUsages, setOpenUsages] = useState<ReadonlySet<number>>(() => new Set());
  const layout = LAYOUT[mode];
  const lines = items.flatMap((item) => (item.kind === "line" ? [item.line] : []));
  const plain = mode === "plain" ? plainSide : undefined;
  const target = commenting?.target;
  const range = target ? targetRange(target) : undefined;
  const isPicked = (places: LinePlace[]) =>
    places.some(
      ({ side, no }) => target && range && target.side === side && no >= range.startLine && no <= range.endLine
    );
  const codeColumn = (side: Side) => (mode === "split" ? layout.code[side === "old" ? 0 : 1]! : layout.code[0]!);
  const slot: LineSlot = plain ? { plain } : "unified";
  // The first line's "+" is the one Tab reaches.
  const head = lines[0];
  const headPlace = head && linePlaces(mode === "split" ? (head.kind === "add" ? "right" : "left") : slot, head)[0];
  const entry = head && headPlace ? `${lineKey(head)}:${headPlace.side}` : undefined;

  /** A declaration's usage on its new line (not on the old half of a side-by-side row). */
  const usageAt = (line: CodeLine, half?: "left" | "right") =>
    half === "left" || plain === "old" || line.kind === "del" || line.newNo === undefined
      ? undefined
      : usages?.byLine.get(line.newNo);
  /**
   * What a new line shows besides its code: the names a language server knew (what they are on
   * hover, their declaration on Ctrl/Cmd-click), a new declaration's name (how often it is used,
   * the places on a click), and inferred types if wanted.
   */
  const lineMarks = (line: CodeLine, half?: "left" | "right") => {
    // A plain view of the old file numbers its lines as `newNo` too, but the facts are the new file's.
    if (half === "left" || plain === "old" || line.kind === "del" || line.newNo === undefined) return {};
    const no = line.newNo;
    const usage = usages?.byLine.get(no);
    const stretch = usage && nameOnLine(line.text, usage.name);
    const names = (facts?.names.get(no) ?? []).filter((fact) => factFits(line.text, fact));
    const decorations: Decoration[] = names
      .filter((fact) => !stretch || fact.column !== stretch.start)
      .map((fact) => ({
        start: fact.column,
        end: fact.column + fact.length,
        wrap: (content, key) => (
          <span key={key} data-rv-name={`${no}:${fact.column}`} data-rv-def={fact.definition ? "" : undefined}>
            {content}
          </span>
        ),
      }));
    if (usage && stretch) {
      const fact = names.find((n) => n.column === stretch.start);
      const toggle = () =>
        setOpenUsages((open) => {
          const next = new Set(open);
          if (!next.delete(usage.line)) next.add(usage.line);
          return next;
        });
      decorations.push({
        ...stretch,
        wrap: (content, key) => (
          <UsageName
            key={key}
            usage={usage}
            open={openUsages.has(usage.line)}
            onToggle={toggle}
            name={`${no}:${stretch.start}`}
            definition={Boolean(fact?.definition)}
          >
            {content}
          </UsageName>
        ),
      });
    }
    const inserts: Insert[] = inlineTypes
      ? (facts?.inlays.get(no) ?? []).map((inlay) => ({
          at: inlay.column,
          node: (key) => (
            <span key={key} aria-hidden className="rv-inlay">
              {inlay.text}
            </span>
          ),
        }))
      : [];
    return { decorations, inserts, newLine: no };
  };
  /** The places a declaration is used, under its line while its name is pressed. */
  const usageRow = (line: CodeLine | undefined, half?: "left" | "right") => {
    const usage = line && usageAt(line, half);
    if (!usage || !usages || !openUsages.has(usage.line)) return null;
    return (
      <CommentRow key={`usage-${usage.line}`} column={codeColumn("new")}>
        <UsageList usage={usage} link={usages.link} />
      </CommentRow>
    );
  };

  /** The comments (and the form being written) under a line, on the sides it stands for. */
  const commentRows = (places: LinePlace[]) => {
    if (!commenting) return null;
    return places.flatMap(({ side, no }) => {
      const column = codeColumn(side);
      const form = (startLine: number, endLine: number, editing: boolean) => (
        <LineCommentForm
          side={side}
          startLine={startLine}
          endLine={endLine}
          original={rangeLines(lines, plain, side, startLine, endLine)}
          body={target?.body ?? ""}
          editing={editing}
          onChange={commenting.write}
          onSave={commenting.save}
          onCancel={commenting.cancel}
        />
      );
      const warnings = commenting.codeWarnings;
      const warningRows = warnings
        ? commenting.warnings
            .filter((w) => w.anchor.side === side && w.anchor.endLine === no)
            .map((warning) => (
              <CommentRow key={warning.id} column={column} warning={warnings.state(warning) === "open"}>
                <WarningView
                  warning={warning}
                  state={warnings.state(warning)}
                  onComment={() => commenting.commentOn(warning)}
                  onDismiss={() => warnings.dismiss(warning)}
                  onReopen={() => warnings.reopen(warning)}
                />
              </CommentRow>
            ))
        : [];
      const rows = commenting.comments
        .filter((c) => c.side === side && c.endLine === no)
        .map((comment) => {
          const { record, thread } = commenting.onGitHub(comment.id);
          return (
            <CommentRow key={comment.id} column={column}>
              {target?.editing === comment.id ? (
                form(comment.startLine, comment.endLine, true)
              ) : (
                <LineCommentView
                  comment={comment}
                  original={rangeLines(lines, plain, side, comment.startLine, comment.endLine)}
                  status={
                    commenting.github.available && (
                      <OnGitHub
                        url={record?.deleted ? undefined : record?.url}
                        pending={thread?.comments[0]?.pending ?? true}
                        placement={record?.placement}
                        sending={commenting.github.sending}
                      />
                    )
                  }
                  onEdit={() => commenting.edit(comment)}
                  onDelete={() => commenting.remove(comment.id)}
                />
              )}
              {thread && <GitHubReplies thread={thread} github={commenting.github} />}
            </CommentRow>
          );
        });
      const threadRows = commenting.threads
        .filter((t) => typeof t.at === "object" && t.at?.side === side && t.at.endLine === no)
        .map((thread) => (
          <CommentRow key={thread.id} column={column}>
            <GitHubThreadView thread={thread} github={commenting.github} />
          </CommentRow>
        ));
      if (
        target &&
        range &&
        target.phase === "writing" &&
        !target.editing &&
        target.side === side &&
        range.endLine === no
      ) {
        rows.push(
          <CommentRow key="new-comment" column={column}>
            {form(range.startLine, range.endLine, false)}
          </CommentRow>
        );
      }
      return [...threadRows, ...warningRows, ...rows];
    });
  };

  /** The cells of one line (or one half of a split row), with what commenting needs. */
  const lineCells = (line: CodeLine, index: number, places: LinePlace[], half?: "left" | "right") => {
    const place = places[0];
    const picked = isPicked(places);
    const gutter =
      commenting && place ? (
        <AddComment
          side={place.side}
          no={place.no}
          plain={mode === "plain"}
          first={`${lineKey(line)}:${place.side}` === entry}
          commenting={commenting}
        />
      ) : null;
    return (
      <div
        className="rv:group/line rv:contents"
        {...(commenting && place && { [LINE_VIEW]: commenting.view, [LINE_SIDE]: place.side, [LINE_NUMBER]: place.no })}
      >
        {mode === "split" ? (
          <>
            <NumberCell
              line={line}
              value={half === "left" ? line.oldNo : line.newNo}
              first
              divider={half === "right"}
              picked={picked}
              gutter={gutter}
            />
            <SignCell line={line} picked={picked} />
          </>
        ) : mode === "unified" ? (
          <>
            <NumberCell line={line} value={line.oldNo} first picked={picked} />
            <NumberCell line={line} value={line.newNo} picked={picked} gutter={gutter} />
            <SignCell line={line} picked={picked} />
          </>
        ) : (
          <NumberCell line={line} value={line.newNo} first picked={picked} gutter={gutter} />
        )}
        <CodeCell line={line} tokens={tokens?.[index]} picked={picked} {...lineMarks(line, half)} />
      </div>
    );
  };

  const rows = runs(items).flatMap((run) => {
    if (run.kind === "row") return [<FullRow key={run.key} row={run} />];
    if (mode === "split") {
      return toSplitRows(run.lines.map((l) => l.line)).map((row) => {
        const left = row.left === undefined ? undefined : run.lines[row.left];
        const right = row.right === undefined ? undefined : run.lines[row.right];
        const leftPlaces = left ? linePlaces("left", left.line) : [];
        const rightPlaces = right ? linePlaces("right", right.line) : [];
        return (
          <Fragment key={`${left ? lineKey(left.line) : ""}/${right ? lineKey(right.line) : ""}`}>
            {left ? lineCells(left.line, left.index, leftPlaces, "left") : <EmptyHalf divider={false} />}
            {right ? lineCells(right.line, right.index, rightPlaces, "right") : <EmptyHalf divider />}
            {commentRows(leftPlaces)}
            {commentRows(rightPlaces)}
            {usageRow(right?.line, "right")}
          </Fragment>
        );
      });
    }
    return run.lines.map(({ line, index }) => {
      const places = linePlaces(slot, line);
      return (
        <Fragment key={lineKey(line)}>
          {lineCells(line, index, places)}
          {usageRow(line)}
          {commentRows(places)}
        </Fragment>
      );
    });
  });

  // The scrollbars stay outside the blocks of rows, so they stick to the bottom of the whole view.
  return (
    <div data-comment-grid className="rv:grid rv:w-full" style={{ gridTemplateColumns: layout.columns }}>
      <RowBlocks rows={rows} columns={layout.columns} />
      {layout.code.map((column, i) => (
        <div
          key={column}
          ref={i === 0 ? scroll.timeline : scroll.scroller}
          onScroll={scroll.onScroll}
          style={{ gridColumn: column }}
          className={cx(i === 0 && "rv-diff-bar", "rv:sticky rv:bottom-0 rv:z-10 rv:overflow-x-auto rv:bg-surface")}
        >
          <div aria-hidden className="rv:h-px" style={{ width: `${width + CODE_PADDING}ch` }} />
        </div>
      ))}
    </div>
  );
}

/** Side by side only helps when there are two sides: a new or deleted file reads better in one column. */
const isOneSided = (lines: CodeLine[]) => lines.every((l) => l.kind === "add") || lines.every((l) => l.kind === "del");

/**
 * Code as a side-by-side or unified diff, or as plain code. Lines never wrap: code that's wider
 * than its column scrolls sideways, both halves of a side-by-side diff together. One-sided changes
 * (like a new file) show in one column. With `file`, lines are highlighted in the context of the
 * whole file. Plain text shows until highlighting is ready; views on screen are highlighted first.
 */
export function DiffView({
  items: given,
  lang,
  mode,
  file,
  commentPath,
  plainSide = "new",
  reveal,
}: {
  items: DiffItem[];
  lang: Language | null;
  mode: CodeViewMode;
  file?: FileSources | undefined;
  /** The file the lines belong to; with it, lines can be commented on. */
  commentPath?: string | undefined;
  /** Which side of the file plain code shows. */
  plainSide?: Side;
  /** A line of the new file to scroll to and point out once it's there (a declaration). */
  reveal?: number | undefined;
}) {
  const scroll = useLinkedScroll();
  const review = use(ReviewContext);
  const commenting = useLineCommenting(commentPath);
  const usages = useLineUsages(commentPath);
  const facts = useFileFacts(commentPath);
  const inlineTypes = Boolean(facts) && (review?.diffOptions.inlineTypes ?? false);
  // Changes in whitespace alone show as unchanged lines, unless the reviewer wants to see them.
  const hideWhitespace = (review?.diffOptions.hideWhitespace ?? true) && mode !== "plain";
  const items = useMemo(
    () =>
      hideWhitespace
        ? mapLineRuns(given, (run) => withoutWhitespaceChanges(run, isWhitespaceSensitive(commentPath ?? "")))
        : given,
    [given, hideWhitespace, commentPath]
  );
  const lines = useMemo(() => items.flatMap((item) => (item.kind === "line" ? [item.line] : [])), [items]);
  // As wide as the widest line, with the types shown inline in it.
  const width = useMemo(() => {
    let widest = codeWidth(lines);
    if (!inlineTypes || !facts) return widest;
    for (const line of lines) {
      const inlays = line.kind === "del" || line.newNo === undefined ? undefined : facts.inlays.get(line.newNo);
      if (inlays) widest = Math.max(widest, codeWidth([line]) + inlays.reduce((sum, i) => sum + i.text.length + 1, 0));
    }
    return widest;
  }, [lines, inlineTypes, facts]);
  const shown: CodeViewMode = mode === "split" && isOneSided(lines) ? "unified" : mode;
  const highlight = useMemo<HighlightRequest | null>(() => {
    if (!lang) return null;
    if (file) return (onScreen) => tokenizeDiff(file, lines, lang, onScreen);
    const code = lines.map((l) => l.text).join("\n");
    return (onScreen) => tokenize(code, lang, onScreen);
  }, [file, lines, lang]);
  const tokens = useTokens(highlight, useOnScreen(scroll.view));

  // What a name is, on hover; a new declaration's name also says how often it is used.
  const nav = use(CodeNavContext);
  const factAt = (element: HTMLElement) => {
    const [line, column] = (element.dataset.rvName ?? "").split(":").map(Number);
    return facts?.names.get(line ?? 0)?.find((fact) => fact.column === column) ?? null;
  };
  const tooltip = useTooltips(scroll.view, "[data-rv-name]", (element) => {
    const fact = factAt(element);
    const usage = element.dataset.rvUsage ? usages?.byLine.get(Number(element.dataset.rvUsage)) : undefined;
    if (!fact?.hover && !usage) return null;
    const definition = fact?.definition && nav ? fact.definition : null;
    return (
      <CodeHover markdown={fact?.hover ?? null}>
        {(usage || definition) && (
          <>
            {usage && <p>{usageSummary(usage)}</p>}
            {definition && (
              <p>
                <Kbd>{isMac() ? "⌘" : "Ctrl"}</Kbd> + click: its declaration in{" "}
                <span className="rv:font-mono">{`${definition.path}:${definition.line}`}</span>
              </p>
            )}
          </>
        )}
      </CodeHover>
    );
  });

  // Ctrl/Cmd-click on a name goes to its declaration; Ctrl/Cmd held underlines the names that can.
  useEffect(() => {
    const element = scroll.view.current;
    if (!element || !nav || !facts) return;
    watchGoToKey();
    const onClick = (event: MouseEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !(event.target instanceof Element)) return;
      const name = event.target.closest<HTMLElement>("[data-rv-def]");
      const definition = name && factAt(name)?.definition;
      if (!definition) return;
      event.preventDefault();
      event.stopPropagation();
      nav.openDefinition(definition);
    };
    element.addEventListener("click", onClick, true);
    return () => element.removeEventListener("click", onClick, true);
  });

  // A declaration's line: scrolled to once its block of rows is there (in a long file, rows fill in
  // blocks for a few seconds), and pointed out.
  useEffect(() => {
    if (reveal === undefined) return;
    let tries = 0;
    const timer = setInterval(() => {
      const code = scroll.view.current?.querySelector(`[data-rv-line="${reveal}"]`);
      if (code || ++tries > 200) {
        clearInterval(timer);
        code?.scrollIntoView({ block: "center" });
        code?.parentElement?.classList.add("rv-revealed");
      }
    }, 50);
    return () => clearInterval(timer);
  }, [reveal, scroll.view]);

  return (
    <div ref={scroll.view} className="rv-diff-view rv:font-mono rv:text-[12.5px] rv:leading-5">
      <Rows
        items={items}
        tokens={tokens}
        mode={shown}
        width={width}
        scroll={scroll}
        commenting={commenting}
        plainSide={plainSide}
        usages={usages}
        facts={facts}
        inlineTypes={inlineTypes}
      />
      {tooltip}
    </div>
  );
}

/** Ctrl or Cmd held: names with a declaration to go to are underlined (see `.rv-goto` in styles.css). */
let watching = false;
function watchGoToKey() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  const set = (on: boolean) => document.documentElement.classList.toggle("rv-goto", on);
  window.addEventListener("keydown", (event) => set(event.ctrlKey || event.metaKey));
  window.addEventListener("keyup", (event) => set(event.ctrlKey || event.metaKey));
  window.addEventListener("pointermove", (event) => set(event.ctrlKey || event.metaKey), { passive: true });
  window.addEventListener("blur", () => set(false));
}
