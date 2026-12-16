import { Plus } from "lucide-react";
import { isWhitespaceSensitive, type LineComment, type Warning } from "@revonion/schema";
import { AnimatePresence, motion } from "motion/react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import {
  createContext,
  Fragment,
  memo,
  use,
  useEffect,
  useMemo,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { tokenize, tokenizeDiff, type FileSources, type Token, type Tokens } from "../highlight/highlighter";
import { useOnScreen, useTokens, type HighlightRequest } from "../highlight/useTokens";
import { codeWidth, lineKey, sameLine, toSplitRows, withoutWhitespaceChanges, type CodeLine } from "../model/diff";
import type { Language } from "../model/language";
import { linePlaces, rangeLines, type LineSlot, type Side } from "../model/line-comments";
import type { DiffMode } from "../model/preferences";
import { cx } from "../util";
import { useMaybeReview, useReview } from "../state/context";
import { mapLineRuns, type DiffItem } from "./items";
import { GitHubReplies, GitHubThreadView, OnGitHub } from "./GitHubThread";
import { LineCommentForm, LineCommentView } from "./LineComments";
import { RowBlocks } from "./RowBlock";
import { WarningView } from "./WarningView";
import { useCodeWarnings, useWarningState } from "./warnings";
import {
  LINE_NUMBER,
  LINE_SIDE,
  LINE_VIEW,
  isPicked,
  toggleUsage,
  useViewStore,
  type ViewStore,
  targetRange,
  useLineCommenting,
  type LineCommenting,
} from "./useLineCommenting";
import { SCROLL_X, useLinkedScroll } from "./useLinkedScroll";
import { useSameLines } from "./useSameLines";
import { useLineUsages, type LineUsages } from "./line-usages";
import { decorate, nameOnLine, type Decoration, type Insert } from "./marks";
import { UsageList, UsageName } from "./Usages";
import { usageSummary } from "./usage-summary";
import { CodeHover } from "./CodeHover";
import { factFits, useFileFacts, type FileFacts } from "./code-facts";
import { CodeNavContext, isMac } from "./code-nav";
import { Kbd } from "../primitives/Kbd";
import { UNFOLD } from "../primitives/motion";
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

/**
 * A row under a line for its comments: the content sits in the code column of the line's side. It
 * folds in and out, inside an AnimatePresence (rows there when the view comes up just show).
 */
function CommentRow({ column, warning = false, children }: { column: number; warning?: boolean; children: ReactNode }) {
  return (
    <motion.div
      {...UNFOLD}
      className="rv:col-span-full rv:grid rv:grid-cols-subgrid rv:overflow-y-clip rv:border-y rv:border-line rv:bg-canvas rv:font-sans"
    >
      <div
        className={cx(
          "rv:min-w-0 rv:space-y-3 rv:py-3 rv:pr-[3ch]",
          warning && "rv:border-l-2 rv:border-routine rv:pl-3"
        )}
        style={{ gridColumn: column }}
      >
        {children}
      </div>
    </motion.div>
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

/** What every line of a view needs alike; it changes rarely (highlighting arrives, another mode). */
interface ViewShared {
  mode: CodeViewMode;
  /** The side of the file plain code comes from; undefined for a diff. */
  plain: Side | undefined;
  slot: LineSlot;
  lines: CodeLine[];
  tokens: Tokens;
  view: ViewStore;
  commenting: LineCommenting | null;
  /** Where the declarations on these lines are used, if the file has any. */
  usages: LineUsages | null;
  /** What a language server knew about the file's names, if anything. */
  facts: FileFacts | null;
  /** Inferred types show inline. */
  inlineTypes: boolean;
  /** The line and side whose "+" Tab reaches: the first line's. */
  entry: string | undefined;
}

const SharedContext = createContext<ViewShared | null>(null);
const useShared = () => use(SharedContext)!;

const codeColumn = (mode: CodeViewMode, side: Side) =>
  mode === "split" ? LAYOUT[mode].code[side === "old" ? 0 : 1]! : LAYOUT[mode].code[0]!;

/** A declaration's usage on its new line (not on the old half of a side-by-side row, not in old code). */
function usageAt(shared: ViewShared, line: CodeLine, half?: "left" | "right") {
  return half === "left" || shared.plain === "old" || line.kind === "del" || line.newNo === undefined
    ? undefined
    : shared.usages?.byLine.get(line.newNo);
}

/**
 * What a new line shows besides its code: the names a language server knew (what they are on
 * hover, their declaration on Ctrl/Cmd-click), a new declaration's name (how often it is used,
 * the places on a click), and inferred types if wanted.
 */
function lineMarks(shared: ViewShared, line: CodeLine, half: "left" | "right" | undefined, usageOpen: boolean) {
  const { facts, inlineTypes, view } = shared;
  // A plain view of the old file numbers its lines as `newNo` too, but the facts are the new file's.
  if (half === "left" || shared.plain === "old" || line.kind === "del" || line.newNo === undefined) return {};
  const no = line.newNo;
  const usage = usageAt(shared, line, half);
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
    decorations.push({
      ...stretch,
      wrap: (content, key) => (
        <UsageName
          key={key}
          usage={usage}
          open={usageOpen}
          onToggle={() => toggleUsage(view, usage.line)}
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
}
/** Rows of a rebuilt view that show the same line don't render again. */
const sameRow = (
  a: { line: CodeLine; index?: number; half?: "left" | "right" | undefined },
  b: { line: CodeLine; index?: number; half?: "left" | "right" | undefined }
) => a.index === b.index && a.half === b.half && sameLine(a.line, b.line);

/**
 * The cells of one line (or one half of a split row). It renders again only when what it shows
 * changes: its colour when lines are picked for a comment, its declaration's places opening.
 */
const LineCells = memo(function LineCells({
  line,
  index,
  half,
}: {
  line: CodeLine;
  index: number;
  half?: "left" | "right" | undefined;
}) {
  const shared = useShared();
  const { mode, commenting, view, entry } = shared;
  const places = linePlaces(half ?? shared.slot, line);
  const picked = useStore(view, (s) => isPicked(s.target, places));
  const usage = usageAt(shared, line, half);
  const usageOpen = useStore(view, (s) => (usage ? s.openUsages.has(usage.line) : false));
  const place = places[0];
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
      <CodeCell
        line={line}
        tokens={shared.tokens?.[index]}
        picked={picked}
        {...lineMarks(shared, line, half, usageOpen)}
      />
    </div>
  );
}, sameRow);

/** The places a declaration is used, under its line while its name is pressed. */
function UsageRow({ line, half }: { line: CodeLine; half?: "left" | "right" | undefined }) {
  const shared = useShared();
  const usage = usageAt(shared, line, half);
  const open = useStore(shared.view, (s) => (usage ? s.openUsages.has(usage.line) : false));
  const shown = usage && shared.usages && open ? { usage, link: shared.usages.link } : null;
  return (
    <AnimatePresence initial={false}>
      {shown && (
        <CommentRow key="usages" column={codeColumn(shared.mode, "new")}>
          <UsageList usage={shown.usage} link={shown.link} />
        </CommentRow>
      )}
    </AnimatePresence>
  );
}

/** What shows under a line: the places of its declaration, and the comments on each of its sides. */
const LineNotes = memo(function LineNotes({ line, half }: { line: CodeLine; half?: "left" | "right" | undefined }) {
  const shared = useShared();
  const places = shared.commenting ? linePlaces(half ?? shared.slot, line) : [];
  const comments = places.map((place) => <PlaceNotes key={place.side} side={place.side} no={place.no} />);
  const usage = <UsageRow line={line} half={half} />;
  // Side by side, the declaration's places come after the comments of both halves.
  return half === undefined ? (
    <>
      {usage}
      {comments}
    </>
  ) : (
    <>
      {comments}
      {half === "right" && usage}
    </>
  );
}, sameRow);

/**
 * The comments (and the form being written) under one line on one side: conversations on GitHub,
 * warnings, the reviewer's comments. Each takes its own part of the review, so a change elsewhere
 * renders nothing here.
 */
function PlaceNotes({ side, no }: { side: Side; no: number }) {
  const { commenting, view, mode, lines, plain } = useShared();
  const path = commenting?.path;
  const column = codeColumn(mode, side);
  const comments = useMaybeReview(
    useShallow((s) => s.answers.lineComments.filter((c) => c.path === path && c.side === side && c.endLine === no))
  );
  const threads = useMaybeReview(
    useShallow((s) =>
      s.lineThreads.filter(
        (t) => t.path === path && typeof t.at === "object" && t.at?.side === side && t.at.endLine === no
      )
    )
  );
  const warnings = (useCodeWarnings() ?? []).filter(
    (w) => w.anchor.path === path && w.anchor.side === side && w.anchor.endLine === no
  );
  const editing = useStore(view, (s) => (s.target?.phase === "writing" ? s.target.editing : undefined));
  const writing = useStore(
    view,
    useShallow((s) => {
      const target = s.target;
      if (!target || target.phase !== "writing" || target.editing || target.side !== side) return null;
      const range = targetRange(target);
      return range.endLine === no ? range : null;
    })
  );
  if (!commenting) return null;
  const form = (startLine: number, endLine: number, isEdit: boolean) => (
    <LineCommentForm
      side={side}
      startLine={startLine}
      endLine={endLine}
      original={rangeLines(lines, plain, side, startLine, endLine)}
      initial={commenting.draft()}
      editing={isEdit}
      onDraft={commenting.write}
      onSave={commenting.save}
      onCancel={commenting.cancel}
    />
  );
  return (
    <AnimatePresence initial={false}>
      {threads?.map((thread) => (
        <CommentRow key={thread.id} column={column}>
          <GitHubThreadView thread={thread} />
        </CommentRow>
      ))}
      {warnings.map((warning) => (
        <WarningRow key={warning.id} warning={warning} column={column} commenting={commenting} />
      ))}
      {comments?.map((comment) => (
        <CommentRow key={comment.id} column={column}>
          {editing === comment.id ? (
            form(comment.startLine, comment.endLine, true)
          ) : (
            <SavedComment
              comment={comment}
              original={rangeLines(lines, plain, side, comment.startLine, comment.endLine)}
              commenting={commenting}
            />
          )}
        </CommentRow>
      ))}
      {writing && (
        <CommentRow key="new-comment" column={column}>
          {form(writing.startLine, writing.endLine, false)}
        </CommentRow>
      )}
    </AnimatePresence>
  );
}

function WarningRow({ warning, column, commenting }: { warning: Warning; column: number; commenting: LineCommenting }) {
  const open = useWarningState(warning) === "open";
  return (
    <CommentRow column={column} warning={open}>
      <WarningView warning={warning} onComment={() => commenting.commentOn(warning)} />
    </CommentRow>
  );
}

/** A saved comment on lines, with where it is on GitHub and the replies there. */
function SavedComment({
  comment,
  original,
  commenting,
}: {
  comment: LineComment;
  original: string[] | undefined;
  commenting: LineCommenting;
}) {
  const { record, thread } = useReview(useShallow((s) => s.onGitHub(comment.id)));
  const available = useReview((s) => s.github.available);
  const sending = useReview((s) => s.github.sending);
  return (
    <>
      <LineCommentView
        comment={comment}
        original={original}
        status={
          available && (
            <OnGitHub
              url={record?.deleted ? undefined : record?.url}
              pending={thread?.comments[0]?.pending ?? true}
              placement={record?.placement}
              sending={sending}
            />
          )
        }
        onEdit={() => commenting.edit(comment)}
        onDelete={() => commenting.remove(comment.id)}
      />
      {thread && <GitHubReplies thread={thread} />}
    </>
  );
}

interface RowsProps {
  items: DiffItem[];
  /** The items' lines, the same while they show the same. */
  lines: CodeLine[];
  tokens: Tokens;
  mode: CodeViewMode;
  width: number;
  scroll: ReturnType<typeof useLinkedScroll>;
  view: ViewStore;
  commenting: LineCommenting | null;
  /** The side of the file plain code comes from. */
  plainSide: Side;
  usages: LineUsages | null;
  facts: FileFacts | null;
  inlineTypes: boolean;
}

/** All rows of a view; it renders again only when the code or how it shows changes, not for comments. */
const Rows = memo(function Rows({
  items,
  lines,
  tokens,
  mode,
  width,
  scroll,
  view,
  commenting,
  plainSide,
  usages,
  facts,
  inlineTypes,
}: RowsProps) {
  const layout = LAYOUT[mode];
  const plain = mode === "plain" ? plainSide : undefined;
  const shared = useMemo<ViewShared>(() => {
    const slot: LineSlot = plain ? { plain } : "unified";
    // The first line's "+" is the one Tab reaches.
    const head = lines[0];
    const headPlace = head && linePlaces(mode === "split" ? (head.kind === "add" ? "right" : "left") : slot, head)[0];
    const entry = head && headPlace ? `${lineKey(head)}:${headPlace.side}` : undefined;
    return { mode, plain, slot, lines, tokens, view, commenting, usages, facts, inlineTypes, entry };
  }, [lines, mode, plain, tokens, view, commenting, usages, facts, inlineTypes]);

  const rows = runs(items).flatMap((run) => {
    if (run.kind === "row") return [<FullRow key={run.key} row={run} />];
    if (mode === "split") {
      return toSplitRows(run.lines.map((l) => l.line)).map((row) => {
        const left = row.left === undefined ? undefined : run.lines[row.left];
        const right = row.right === undefined ? undefined : run.lines[row.right];
        return (
          <Fragment key={`${left ? lineKey(left.line) : ""}/${right ? lineKey(right.line) : ""}`}>
            {left ? <LineCells line={left.line} index={left.index} half="left" /> : <EmptyHalf divider={false} />}
            {right ? <LineCells line={right.line} index={right.index} half="right" /> : <EmptyHalf divider />}
            {left && <LineNotes line={left.line} half="left" />}
            {right && <LineNotes line={right.line} half="right" />}
          </Fragment>
        );
      });
    }
    return run.lines.map(({ line, index }) => (
      <Fragment key={lineKey(line)}>
        <LineCells line={line} index={index} />
        <LineNotes line={line} />
      </Fragment>
    ));
  });

  // The scrollbars stay outside the blocks of rows, so they stick to the bottom of the whole view.
  return (
    <SharedContext value={shared}>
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
    </SharedContext>
  );
});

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
  const diffOptions = useMaybeReview((s) => s.diffOptions);
  const view = useViewStore();
  const commenting = useLineCommenting(commentPath, view);
  const usages = useLineUsages(commentPath);
  const facts = useFileFacts(commentPath);
  const inlineTypes = Boolean(facts) && (diffOptions?.inlineTypes ?? false);
  // Changes in whitespace alone show as unchanged lines, unless the reviewer wants to see them.
  const hideWhitespace = (diffOptions?.hideWhitespace ?? true) && mode !== "plain";
  const items = useMemo(
    () =>
      hideWhitespace
        ? mapLineRuns(given, (run) => withoutWhitespaceChanges(run, isWhitespaceSensitive(commentPath ?? "")))
        : given,
    [given, hideWhitespace, commentPath]
  );
  const lines = useSameLines(
    useMemo(() => items.flatMap((item) => (item.kind === "line" ? [item.line] : [])), [items])
  );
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
        lines={lines}
        tokens={tokens}
        mode={shown}
        width={width}
        scroll={scroll}
        view={view}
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
